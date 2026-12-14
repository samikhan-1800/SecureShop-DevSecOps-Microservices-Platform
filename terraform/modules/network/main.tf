# -----------------------------------------------------------------------------
# Network: subnets, route tables and security groups.
#
# The tooling host was created manually inside an existing VPC (the default
# VPC). Rather than building a second VPC and peering it, this module carves
# dedicated subnets and route tables for the cluster and the database out of
# that same VPC, so every host talks over private IPs with no peering cost.
# -----------------------------------------------------------------------------

variable "project" { type = string }
variable "vpc_id" { type = string }
variable "cluster_subnet_cidrs" { type = list(string) }
variable "db_subnet_cidrs" { type = list(string) }
variable "web_allowed_cidrs" { type = list(string) }
variable "tooling_eni_id" { type = string }
variable "instance_type" { type = string }

data "aws_internet_gateway" "this" {
  filter {
    name   = "attachment.vpc-id"
    values = [var.vpc_id]
  }
}

# Only use AZs where the node instance type is actually offered.
data "aws_ec2_instance_type_offerings" "nodes" {
  location_type = "availability-zone"
  filter {
    name   = "instance-type"
    values = [var.instance_type]
  }
}

locals {
  azs = slice(sort(data.aws_ec2_instance_type_offerings.nodes.locations), 0, 2)
}

# --- Subnets -------------------------------------------------------------------

#trivy:ignore:AVD-AWS-0164 Nodes need public IPs to pull images without a NAT gateway (~$32/month); inbound is restricted by security groups.
resource "aws_subnet" "cluster" {
  count                   = length(var.cluster_subnet_cidrs)
  vpc_id                  = var.vpc_id
  cidr_block              = var.cluster_subnet_cidrs[count.index]
  availability_zone       = local.azs[count.index % length(local.azs)]
  map_public_ip_on_launch = true

  tags = { Name = "${var.project}-cluster-${count.index + 1}", Tier = "public" }
}

resource "aws_subnet" "db" {
  count             = length(var.db_subnet_cidrs)
  vpc_id            = var.vpc_id
  cidr_block        = var.db_subnet_cidrs[count.index]
  availability_zone = local.azs[count.index % length(local.azs)]

  tags = { Name = "${var.project}-db-${count.index + 1}", Tier = "private" }
}

# --- Route tables ----------------------------------------------------------------

resource "aws_route_table" "public" {
  vpc_id = var.vpc_id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = data.aws_internet_gateway.this.id
  }
  tags = { Name = "${var.project}-public" }
}

resource "aws_route_table_association" "cluster" {
  count          = length(aws_subnet.cluster)
  subnet_id      = aws_subnet.cluster[count.index].id
  route_table_id = aws_route_table.public.id
}

# No default route: the database subnets can only talk inside the VPC.
resource "aws_route_table" "private" {
  vpc_id = var.vpc_id
  tags   = { Name = "${var.project}-private" }
}

resource "aws_route_table_association" "db" {
  count          = length(aws_subnet.db)
  subnet_id      = aws_subnet.db[count.index].id
  route_table_id = aws_route_table.private.id
}

# --- Security groups ---------------------------------------------------------------

resource "aws_security_group" "tooling" {
  name        = "${var.project}-tooling"
  description = "SecureShop tooling host: public HTTP via Nginx, log/registry ports for the cluster"
  vpc_id      = var.vpc_id
  tags        = { Name = "${var.project}-tooling" }
}

resource "aws_security_group" "cluster" {
  name        = "${var.project}-cluster"
  description = "SecureShop Kubernetes nodes"
  vpc_id      = var.vpc_id
  tags        = { Name = "${var.project}-cluster" }
}

resource "aws_security_group" "rds" {
  name        = "${var.project}-rds"
  description = "SecureShop PostgreSQL: only reachable from cluster nodes and the tooling host"
  vpc_id      = var.vpc_id
  tags        = { Name = "${var.project}-rds" }
}

# Tooling host ---------------------------------------------------------------------

#trivy:ignore:AVD-AWS-0107 Public HTTP is the point of the tooling host (dashboards + GitHub webhook); every UI behind it requires login.
resource "aws_vpc_security_group_ingress_rule" "tooling_http" {
  for_each          = toset(var.web_allowed_cidrs)
  security_group_id = aws_security_group.tooling.id
  description       = "HTTP to Nginx reverse proxy"
  cidr_ipv4         = each.value
  from_port         = 80
  to_port           = 80
  ip_protocol       = "tcp"
}

resource "aws_vpc_security_group_ingress_rule" "tooling_from_cluster" {
  for_each = {
    loki     = 3100
    registry = 5000
  }
  security_group_id            = aws_security_group.tooling.id
  description                  = "${each.key} from cluster nodes"
  referenced_security_group_id = aws_security_group.cluster.id
  from_port                    = each.value
  to_port                      = each.value
  ip_protocol                  = "tcp"
}

#trivy:ignore:AVD-AWS-0104 Hosts must reach package mirrors, GitHub, Docker Hub and AWS APIs.
resource "aws_vpc_security_group_egress_rule" "tooling_all" {
  security_group_id = aws_security_group.tooling.id
  description       = "All outbound"
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "-1"
}

# Attach the extra SG to the manually created instance without replacing the
# SG(s) the user already put on it (e.g. their SSH rule).
resource "aws_network_interface_sg_attachment" "tooling" {
  security_group_id    = aws_security_group.tooling.id
  network_interface_id = var.tooling_eni_id
}

# Cluster nodes -------------------------------------------------------------------

resource "aws_vpc_security_group_ingress_rule" "cluster_self" {
  security_group_id            = aws_security_group.cluster.id
  description                  = "Node-to-node (API server, kubelet, Flannel VXLAN, NodePorts)"
  referenced_security_group_id = aws_security_group.cluster.id
  ip_protocol                  = "-1"
}

resource "aws_vpc_security_group_ingress_rule" "cluster_from_tooling" {
  for_each = {
    ssh           = 22
    apiserver     = 6443
    node_exporter = 9100
  }
  security_group_id            = aws_security_group.cluster.id
  description                  = "${each.key} from tooling host (Ansible, Jenkins, Prometheus)"
  referenced_security_group_id = aws_security_group.tooling.id
  from_port                    = each.value
  to_port                      = each.value
  ip_protocol                  = "tcp"
}

#trivy:ignore:AVD-AWS-0107 This is the public storefront entry point (Nginx Ingress on the control-plane Elastic IP).
resource "aws_vpc_security_group_ingress_rule" "cluster_http" {
  for_each          = toset(var.web_allowed_cidrs)
  security_group_id = aws_security_group.cluster.id
  description       = "Storefront HTTP via Nginx Ingress"
  cidr_ipv4         = each.value
  from_port         = 80
  to_port           = 80
  ip_protocol       = "tcp"
}

#trivy:ignore:AVD-AWS-0104 Nodes pull container images and OS packages from the internet.
resource "aws_vpc_security_group_egress_rule" "cluster_all" {
  security_group_id = aws_security_group.cluster.id
  description       = "All outbound"
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "-1"
}

# RDS ------------------------------------------------------------------------------

resource "aws_vpc_security_group_ingress_rule" "rds_from" {
  for_each = {
    cluster = aws_security_group.cluster.id
    tooling = aws_security_group.tooling.id
  }
  security_group_id            = aws_security_group.rds.id
  description                  = "PostgreSQL from ${each.key}"
  referenced_security_group_id = each.value
  from_port                    = 5432
  to_port                      = 5432
  ip_protocol                  = "tcp"
}

output "cluster_subnet_ids" { value = aws_subnet.cluster[*].id }
output "db_subnet_ids" { value = aws_subnet.db[*].id }
output "cluster_sg_id" { value = aws_security_group.cluster.id }
output "rds_sg_id" { value = aws_security_group.rds.id }
output "tooling_sg_id" { value = aws_security_group.tooling.id }
