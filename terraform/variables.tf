variable "region" {
  description = "AWS region. bootstrap.sh detects it from the tooling host's instance metadata."
  type        = string
  default     = "us-east-1"
}

variable "project" {
  description = "Name prefix for every resource."
  type        = string
  default     = "secureshop"
}

# --- Adopted (pre-existing) tooling host -------------------------------------

variable "tooling_instance_id" {
  description = "Instance id of the manually created tooling host. bootstrap.sh reads it from instance metadata."
  type        = string
}

# --- Kubernetes cluster ------------------------------------------------------

variable "control_plane_instance_type" {
  description = "Control-plane node size. t3.small (2 vCPU / 2 GiB) is the smallest size kubeadm accepts without skipping preflight checks."
  type        = string
  default     = "t3.small"
}

variable "worker_instance_type" {
  description = "Worker node size. t3.small gives 2 GiB per worker, enough for 2 replicas of every service plus agents."
  type        = string
  default     = "t3.small"
}

variable "worker_count" {
  type    = number
  default = 2
}

variable "node_volume_size_gb" {
  type    = number
  default = 20
}

variable "k8s_version" {
  description = "Kubernetes minor version installed from pkgs.k8s.io."
  type        = string
  default     = "1.36"
}

variable "cluster_subnet_cidrs" {
  description = "Public subnets for cluster nodes, carved out of the tooling host's VPC (default VPC uses 172.31.0.0/16 with /20s up to 172.31.95.255)."
  type        = list(string)
  default     = ["172.31.128.0/24", "172.31.129.0/24"]
}

variable "db_subnet_cidrs" {
  description = "Private (no internet route) subnets for RDS. Two AZs are required for a DB subnet group."
  type        = list(string)
  default     = ["172.31.144.0/24", "172.31.145.0/24"]
}

variable "web_allowed_cidrs" {
  description = "CIDRs allowed to reach HTTP on the tooling host and the cluster ingress. GitHub webhooks need the tooling host to be reachable."
  type        = list(string)
  default     = ["0.0.0.0/0"]
}

# --- Database ----------------------------------------------------------------

variable "db_instance_class" {
  type    = string
  default = "db.t3.micro"
}

variable "db_engine_version" {
  type    = string
  default = "17"
}

variable "db_allocated_storage_gb" {
  type    = number
  default = 20
}

# --- CI/CD -------------------------------------------------------------------

variable "git_repo_url" {
  description = "HTTPS URL of this repository (bootstrap.sh reads it from `git remote get-url origin`)."
  type        = string
}

variable "git_branch" {
  type    = string
  default = "main"
}

variable "github_token" {
  description = "GitHub token Jenkins uses to clone the (private) repo and that Ansible uses to register the webhook. Fine-grained: Contents=read, Webhooks=read/write, Metadata=read."
  type        = string
  sensitive   = true
}

variable "slack_webhook_url" {
  description = "Optional Slack incoming-webhook URL for pipeline notifications. Empty = notifications only logged."
  type        = string
  default     = ""
  sensitive   = true
}

variable "notification_email" {
  description = "Optional e-mail to subscribe to the order-notification SNS topic (AWS sends a confirmation mail)."
  type        = string
  default     = ""
}

# --- Cost control ------------------------------------------------------------

variable "schedule_enabled" {
  description = "Stop/start the platform on a schedule with EventBridge Scheduler (no Lambda needed)."
  type        = bool
  default     = true
}

variable "schedule_timezone" {
  type    = string
  default = "Asia/Karachi"
}

variable "schedule_stop_cron" {
  type    = string
  default = "cron(0 1 * * ? *)"
}

variable "schedule_start_cron" {
  type    = string
  default = "cron(0 9 * * ? *)"
}

variable "schedule_include_tooling_host" {
  description = "Also stop/start the (most expensive) tooling host on the schedule."
  type        = bool
  default     = true
}

# --- Automation hand-off -----------------------------------------------------

variable "run_ansible" {
  description = "Run the Ansible playbooks from Terraform once infrastructure is up. Set false only for debugging."
  type        = bool
  default     = true
}

variable "cluster_ssh_key_path" {
  description = "Where Terraform writes the generated SSH private key for cluster nodes (on the machine running Terraform = the tooling host)."
  type        = string
  default     = "~/.ssh/secureshop-cluster.pem"
}
