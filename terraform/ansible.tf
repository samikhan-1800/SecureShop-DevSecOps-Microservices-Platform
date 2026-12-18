# -----------------------------------------------------------------------------
# Terraform -> Ansible hand-off. As soon as the nodes exist Terraform:
#   1. writes the SSH key, inventory and (non-secret) variables for Ansible,
#   2. runs cluster-bootstrap.yml  (kubeadm init/join, CNI, Ingress, RBAC),
#   3. runs tooling-host-setup.yml (Jenkins/JCasC, SonarQube, monitoring...).
# The playbooks re-run whenever any file under ansible/ (or the JCasC /
# monitoring config they ship) changes, so `terraform apply` is the only
# command ever needed. Secrets are NOT written here: Ansible pulls them from
# Secrets Manager at run time.
# -----------------------------------------------------------------------------

locals {
  ansible_dir = abspath("${path.root}/../ansible")
  ssh_key     = pathexpand(var.cluster_ssh_key_path)

  # Hash of everything the playbooks deploy -> re-run Ansible on change.
  config_hash = sha1(join("", concat(
    [for f in sort(fileset("${path.root}/../ansible", "**")) : filesha1("${path.root}/../ansible/${f}") if !startswith(f, "inventory/")],
    [for f in sort(fileset("${path.root}/../jenkins", "casc/**")) : filesha1("${path.root}/../jenkins/${f}")],
    [filesha1("${path.root}/../jenkins/plugins.txt")],
    [for f in sort(fileset("${path.root}/../monitoring", "**")) : filesha1("${path.root}/../monitoring/${f}")],
    [for f in sort(fileset("${path.root}/../k8s/cluster", "**")) : filesha1("${path.root}/../k8s/cluster/${f}")],
  )))
}

resource "local_sensitive_file" "cluster_ssh_key" {
  filename        = local.ssh_key
  content         = module.compute.ssh_private_key
  file_permission = "0600"
}

resource "local_file" "inventory" {
  filename        = "${local.ansible_dir}/inventory/hosts.ini"
  file_permission = "0644"
  content = templatefile("${path.module}/templates/hosts.ini.tftpl", {
    control_plane_ip = module.compute.control_plane.private_ip
    workers          = module.compute.workers
    admin_ip         = module.compute.admin.private_ip
    ssh_key          = local.ssh_key
  })
}

resource "local_file" "ansible_vars" {
  filename        = "${local.ansible_dir}/inventory/group_vars/all.yml"
  file_permission = "0644"
  content = templatefile("${path.module}/templates/terraform-vars.yml.tftpl", {
    project                  = var.project
    region                   = var.region
    k8s_version              = var.k8s_version
    tooling_private_ip       = data.aws_instance.tooling.private_ip
    tooling_public_ip        = data.aws_eip.tooling.public_ip
    control_plane_private_ip = module.compute.control_plane.private_ip
    cluster_ingress_ip       = module.compute.ingress_public_ip
    admin_ingress_ip         = module.compute.admin_public_ip
    media_bucket             = aws_s3_bucket.media.bucket
    expected_node_count      = 2 + var.worker_count
    secret_id                = module.secrets.secret_name
    tooling_runtime_role_arn = module.iam.tooling_runtime_role_arn
    sns_topic_arn            = aws_sns_topic.notifications.arn
    rds_identifier           = module.rds.identifier
    git_repo_url             = var.git_repo_url
    git_branch               = var.git_branch
    repo_owner               = local.repo_owner
    repo_name                = local.repo_name
  })
}

resource "null_resource" "cluster_bootstrap" {
  count = var.run_ansible ? 1 : 0

  triggers = {
    nodes       = join(",", module.compute.node_ids)
    config_hash = local.config_hash
  }

  provisioner "local-exec" {
    working_dir = local.ansible_dir
    command     = "ansible-playbook cluster-bootstrap.yml"
    environment = {
      ANSIBLE_CONFIG = "${local.ansible_dir}/ansible.cfg"
    }
  }

  depends_on = [
    local_sensitive_file.cluster_ssh_key,
    local_file.inventory,
    local_file.ansible_vars,
  ]
}

resource "null_resource" "tooling_setup" {
  count = var.run_ansible ? 1 : 0

  triggers = {
    nodes       = join(",", module.compute.node_ids)
    config_hash = local.config_hash
    secret      = module.secrets.secret_arn
  }

  provisioner "local-exec" {
    working_dir = local.ansible_dir
    command     = "ansible-playbook tooling-host-setup.yml"
    environment = {
      ANSIBLE_CONFIG = "${local.ansible_dir}/ansible.cfg"
    }
  }

  depends_on = [
    null_resource.cluster_bootstrap,
    null_resource.tooling_host_settings,
    module.rds,
    module.secrets,
    module.network,
  ]
}
