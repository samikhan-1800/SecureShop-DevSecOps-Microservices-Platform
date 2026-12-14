#!/usr/bin/env bash
# =============================================================================
# SecureShop - one-command platform bootstrap.
#
# Run ON THE TOOLING HOST (Ubuntu, with an IAM role attached) from a clone of
# this repository:
#
#     export GITHUB_TOKEN=github_pat_...      # Contents: read, Webhooks: read/write
#     ./bootstrap.sh
#
# What it does (idempotent - safe to re-run at any time):
#   1. installs Terraform, AWS CLI v2, jq and an isolated Ansible venv
#   2. creates the S3 + DynamoDB Terraform state backend (first run only)
#   3. terraform apply  ->  VPC subnets/SGs, 3 k8s nodes, EIP, RDS, Secrets
#      Manager, IAM, SNS, power automation  ->  Ansible cluster-bootstrap.yml  ->
#      Ansible tooling-host-setup.yml (Jenkins, SonarQube, Trivy, monitoring)
#   4. prints every URL
#
# Credentials: none on disk. Terraform uses the instance role via IMDSv2;
# every generated password lives in AWS Secrets Manager (secureshop/platform).
#
# Flags:  --tools-only  install Terraform/AWS CLI/Ansible only (no AWS access needed)
#         --plan        show the Terraform plan and stop
#         --destroy     tear the platform down (state bucket is kept)
# =============================================================================
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TF_DIR="$REPO_ROOT/terraform"
STATE_DIR="$TF_DIR/bootstrap-state"
VENV="$HOME/.secureshop/venv"
PROJECT="secureshop"
MODE="apply"

case "${1:-}" in
  --tools-only) MODE="tools" ;;
  --plan) MODE="plan" ;;
  --destroy) MODE="destroy" ;;
  "") ;;
  *) echo "usage: $0 [--tools-only|--plan|--destroy]" >&2; exit 2 ;;
esac

c_blue=$'\e[1;34m'; c_green=$'\e[1;32m'; c_yellow=$'\e[1;33m'; c_red=$'\e[1;31m'; c_off=$'\e[0m'
step() { printf '\n%s==> %s%s\n' "$c_blue" "$*" "$c_off"; }
ok()   { printf '%s    ✓ %s%s\n' "$c_green" "$*" "$c_off"; }
warn() { printf '%s    ! %s%s\n' "$c_yellow" "$*" "$c_off"; }
die()  { printf '%s    ✗ %s%s\n' "$c_red" "$*" "$c_off" >&2; exit 1; }

imds() {
  local token
  token="$(curl -fsS -X PUT http://169.254.169.254/latest/api/token \
    -H 'X-aws-ec2-metadata-token-ttl-seconds: 300' --max-time 3)" || return 1
  curl -fsS -H "X-aws-ec2-metadata-token: $token" --max-time 3 "http://169.254.169.254/latest/$1"
}

# ----------------------------------------------------------------------------- preflight
step "Preflight checks"
[[ "$(uname -s)" == "Linux" ]] || die "Run this on the tooling host (Ubuntu), not on your laptop."
grep -qi ubuntu /etc/os-release || die "Ubuntu is required."
[[ $EUID -ne 0 ]] || die "Run as the 'ubuntu' user, not root (sudo is used where needed)."
sudo -n true 2>/dev/null || die "Passwordless sudo is required."

INSTANCE_ID="$(imds meta-data/instance-id)" || die "Cannot reach instance metadata - is this an EC2 instance?"
REGION="$(imds meta-data/placement/region)"
ok "instance $INSTANCE_ID in $REGION"

# ----------------------------------------------------------------------------- tools
step "Installing tooling (idempotent)"
export DEBIAN_FRONTEND=noninteractive
sudo apt-get update -qq
sudo apt-get install -y -qq curl unzip jq git gnupg lsb-release python3-venv python3-pip >/dev/null
ok "base packages"

if ! command -v terraform >/dev/null; then
  curl -fsSL https://apt.releases.hashicorp.com/gpg | sudo gpg --dearmor --yes -o /usr/share/keyrings/hashicorp.gpg
  echo "deb [signed-by=/usr/share/keyrings/hashicorp.gpg] https://apt.releases.hashicorp.com $(lsb_release -cs) main" \
    | sudo tee /etc/apt/sources.list.d/hashicorp.list >/dev/null
  sudo apt-get update -qq && sudo apt-get install -y -qq terraform >/dev/null
fi
ok "$(terraform version | head -1)"

if ! command -v aws >/dev/null; then
  tmp="$(mktemp -d)"
  curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-$(uname -m).zip" -o "$tmp/awscli.zip"
  unzip -q "$tmp/awscli.zip" -d "$tmp"
  sudo "$tmp/aws/install" --update >/dev/null
  rm -rf "$tmp"
fi
ok "$(aws --version 2>&1 | cut -d' ' -f1)"

if [[ ! -x "$VENV/bin/ansible-playbook" ]]; then
  python3 -m venv "$VENV"
fi
"$VENV/bin/pip" install -q --upgrade pip
"$VENV/bin/pip" install -q 'ansible-core>=2.20,<2.21' passlib
export PATH="$VENV/bin:$PATH"
(cd "$REPO_ROOT/ansible" && ansible-galaxy collection install -r requirements.yml -p collections >/dev/null)
ok "$(ansible --version | head -1)"

if [[ "$MODE" == "tools" ]]; then
  ok "tooling installed - attach the IAM role, export GITHUB_TOKEN and run ./bootstrap.sh"
  exit 0
fi

step "AWS + repository checks"
if ! imds meta-data/iam/security-credentials/ >/dev/null 2>&1; then
  die "No IAM role is attached to $INSTANCE_ID. Attach a role with AdministratorAccess
      (EC2 console -> Actions -> Security -> Modify IAM role) and re-run."
fi
ok "instance role: $(imds meta-data/iam/security-credentials/)"

if [[ "$MODE" != "destroy" ]]; then
  [[ -n "${GITHUB_TOKEN:-}" ]] || die "export GITHUB_TOKEN=<fine-grained PAT with Contents:read + Webhooks:read/write> first."
fi

REPO_URL="$(git -C "$REPO_ROOT" remote get-url origin 2>/dev/null || true)"
# Never let a token embedded in the clone URL leak into Terraform/Jenkins config.
REPO_URL="$(sed -E 's#^https://[^@/]+@#https://#' <<<"$REPO_URL")"
REPO_URL="${REPO_URL%.git}.git"
[[ "$REPO_URL" == https://github.com/* ]] || die "origin must be an https://github.com/... URL (found: '${REPO_URL}')."
BRANCH="$(git -C "$REPO_ROOT" symbolic-ref --short HEAD 2>/dev/null || echo main)"
ok "repository $REPO_URL ($BRANCH)"


export AWS_REGION="$REGION" AWS_DEFAULT_REGION="$REGION"
ACCOUNT_ID="$(aws sts get-caller-identity --query Account --output text)" || die "AWS credentials from the instance role are not working."
ok "AWS account $ACCOUNT_ID"

# ----------------------------------------------------------------------------- state backend
STATE_BUCKET="${PROJECT}-tfstate-${ACCOUNT_ID}"
LOCK_TABLE="${PROJECT}-tf-locks"

step "Terraform state backend"
if aws s3api head-bucket --bucket "$STATE_BUCKET" >/dev/null 2>&1; then
  ok "s3://$STATE_BUCKET already exists"
else
  terraform -chdir="$STATE_DIR" init -input=false -no-color >/dev/null
  terraform -chdir="$STATE_DIR" apply -input=false -auto-approve -no-color \
    -var "region=$REGION" -var "project=$PROJECT"
  ok "created s3://$STATE_BUCKET + DynamoDB $LOCK_TABLE"
fi

# ----------------------------------------------------------------------------- platform
step "Terraform: platform ($MODE)"
terraform -chdir="$TF_DIR" init -input=false -no-color -reconfigure \
  -backend-config="bucket=$STATE_BUCKET" \
  -backend-config="region=$REGION" \
  -backend-config="dynamodb_table=$LOCK_TABLE" >/dev/null
ok "backend initialised"

export TF_IN_AUTOMATION=1
export TF_VAR_region="$REGION"
export TF_VAR_tooling_instance_id="$INSTANCE_ID"
export TF_VAR_git_repo_url="$REPO_URL"
export TF_VAR_git_branch="$BRANCH"
export TF_VAR_github_token="${GITHUB_TOKEN:-unused-for-destroy}"
[[ -n "${SLACK_WEBHOOK_URL:-}" ]] && export TF_VAR_slack_webhook_url="$SLACK_WEBHOOK_URL"
[[ -n "${NOTIFICATION_EMAIL:-}" ]] && export TF_VAR_notification_email="$NOTIFICATION_EMAIL"
export ANSIBLE_FORCE_COLOR=1

case "$MODE" in
  plan)
    terraform -chdir="$TF_DIR" plan -input=false
    exit 0
    ;;
  destroy)
    warn "This destroys the cluster nodes, RDS database and generated secrets."
    read -r -p "    Type 'destroy' to continue: " answer
    [[ "$answer" == "destroy" ]] || die "aborted"
    terraform -chdir="$TF_DIR" destroy -input=false -auto-approve
    ok "platform destroyed (the tooling host and state bucket are kept)"
    exit 0
    ;;
esac

started=$SECONDS
terraform -chdir="$TF_DIR" apply -input=false -auto-approve
mins=$(( (SECONDS - started) / 60 ))

# ----------------------------------------------------------------------------- summary
out() { terraform -chdir="$TF_DIR" output -raw "$1" 2>/dev/null || echo "-"; }
step "SecureShop is up (${mins} min)"
cat <<EOF

    Storefront     $(out storefront_url)
    Jenkins        $(out jenkins_url)
    SonarQube      $(out sonarqube_url)
    Grafana        $(out grafana_url)
    Prometheus     $(out prometheus_url)

    All passwords: AWS Secrets Manager -> $(out secret_name)
      aws secretsmanager get-secret-value --secret-id $(out secret_name) \\
        --query SecretString --output text | jq .

    Jenkins builds every service on the first scan; the storefront is live once
    the frontend and api-gateway pipelines finish (~15 min). After that, every
    git push deploys automatically.
EOF
