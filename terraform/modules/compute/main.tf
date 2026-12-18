# -----------------------------------------------------------------------------
# Compute: the kubeadm nodes (control plane, workers and a dedicated admin
# node) + one Elastic IP per public entry point (storefront / admin portal).
# The tooling host is adopted (looked up), not created - see root main.tf.
# -----------------------------------------------------------------------------

variable "project" { type = string }
variable "subnet_ids" { type = list(string) }
variable "security_group_id" { type = string }
variable "instance_profile" { type = string }
variable "control_plane_instance_type" { type = string }
variable "worker_instance_type" { type = string }
variable "worker_count" { type = number }
variable "admin_instance_type" { type = string }
variable "volume_size_gb" { type = number }

# Always the current Canonical Ubuntu 24.04 LTS image for the region.
data "aws_ssm_parameter" "ubuntu" {
  name = "/aws/service/canonical/ubuntu/server/24.04/stable/current/amd64/hvm/ebs-gp3/ami-id"
}

# SSH key used only by Ansible (running on the tooling host) to reach the nodes.
resource "tls_private_key" "cluster" {
  algorithm = "ED25519"
}

resource "aws_key_pair" "cluster" {
  key_name   = "${var.project}-cluster"
  public_key = tls_private_key.cluster.public_key_openssh
}

locals {
  nodes = merge(
    {
      "control-plane" = {
        role          = "control-plane"
        instance_type = var.control_plane_instance_type
        subnet_id     = var.subnet_ids[0]
      }
    },
    {
      for i in range(var.worker_count) : "worker-${i + 1}" => {
        role          = "worker"
        instance_type = var.worker_instance_type
        subnet_id     = var.subnet_ids[i % length(var.subnet_ids)]
      }
    },
    {
      # Isolated back-office node: tainted so only admin-service/admin-portal
      # (which tolerate it) run here, with its own public IP and ingress.
      "admin" = {
        role          = "admin"
        instance_type = var.admin_instance_type
        subnet_id     = var.subnet_ids[length(var.subnet_ids) - 1]
      }
    }
  )
}

resource "aws_instance" "node" {
  for_each = local.nodes

  ami                    = data.aws_ssm_parameter.ubuntu.value
  instance_type          = each.value.instance_type
  subnet_id              = each.value.subnet_id
  vpc_security_group_ids = [var.security_group_id]
  key_name               = aws_key_pair.cluster.key_name
  iam_instance_profile   = var.instance_profile

  # kube-proxy / Flannel route pod traffic through the node.
  source_dest_check = false

  metadata_options {
    http_endpoint = "enabled"
    http_tokens   = "required" # IMDSv2 only
    # 2 hops so pods (notification-service -> SNS) can use the node role.
    http_put_response_hop_limit = 2
  }

  root_block_device {
    volume_type           = "gp3"
    volume_size           = var.volume_size_gb
    encrypted             = true
    delete_on_termination = true
  }

  tags = {
    Name = "${var.project}-${each.key}"
    Role = "k8s-${each.value.role}"
  }

  lifecycle {
    # A newer Ubuntu AMI must not silently rebuild a running cluster.
    ignore_changes = [ami]
  }
}

# Stable public address for the storefront (Nginx Ingress runs on the
# control-plane node with hostNetwork, so it survives worker drains).
resource "aws_eip" "ingress" {
  domain   = "vpc"
  instance = aws_instance.node["control-plane"].id
  tags     = { Name = "${var.project}-ingress" }
}

# Separate public address for the admin portal: a different instance, a
# different IP and its own ingress controller - nothing admin-related is
# reachable through the storefront address.
resource "aws_eip" "admin" {
  domain   = "vpc"
  instance = aws_instance.node["admin"].id
  tags     = { Name = "${var.project}-admin-ingress" }
}

output "ssh_private_key" {
  value     = tls_private_key.cluster.private_key_openssh
  sensitive = true
}

output "control_plane" {
  value = {
    id         = aws_instance.node["control-plane"].id
    private_ip = aws_instance.node["control-plane"].private_ip
  }
}

output "workers" {
  value = {
    for k, v in aws_instance.node : k => { id = v.id, private_ip = v.private_ip }
    if local.nodes[k].role == "worker"
  }
}

output "admin" {
  value = {
    id         = aws_instance.node["admin"].id
    private_ip = aws_instance.node["admin"].private_ip
  }
}

output "admin_public_ip" {
  value = aws_eip.admin.public_ip
}

output "node_ids" {
  value = [for n in aws_instance.node : n.id]
}

output "ingress_public_ip" {
  value = aws_eip.ingress.public_ip
}
