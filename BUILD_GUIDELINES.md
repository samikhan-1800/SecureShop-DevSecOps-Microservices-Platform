# SecureShop DevSecOps Microservices Platform — Build Guidelines

> **Repository:** `https://github.com/samikhan-1800/SecureShop-DevSecOps-Microservices-Platform.git`
> **Git Author Policy:** All commits must be authored solely by `Muhammad Sami <sp23-bse-039@cuiwah.edu.pk>` with **no** `Co-Authored-By` trailers.
> **Auth / PAT Handling:** The GitHub Fine-Grained PAT is stored locally in Git Credential Manager / `.env` (gitignored) and **never** committed in plaintext to tracked files (GitHub Push Protection & Secret Scanning automatically block/revoke exposed `github_pat_*` tokens).
> **SSH Key Path (Windows):** `C:\Users\Sami Khan\Downloads\devops-semester-project.pem` (EC2 OS: Ubuntu 26.04 / 24.04 LTS).

---

## 0. Automation Mandate (read this first)
**No manual configuration steps anywhere in this project.** Every piece of infrastructure, every tool installation, every deployment, every monitoring/logging setup, and every security check must be reachable by running automation — not by SSHing in and typing commands by hand. Concretely:

- **Infrastructure provisioning** → Terraform (one `terraform apply`, nothing clicked in the AWS console)
- **Server configuration / tool installation** → Ansible playbooks, invoked automatically by Terraform provisioners (or a single bootstrap script Terraform triggers) — not manual `apt install` sessions
- **Kubernetes cluster bootstrap** (kubeadm init, worker join, CNI, Ingress) → scripted end-to-end in Ansible, idempotent, re-runnable
- **Code → Deploy** → Jenkins pipeline, triggered by `git push`, no manual `kubectl apply` ever
- **Monitoring & logging setup** → Prometheus/Grafana/Loki installed and dashboards provisioned as code (Helm values + Grafana provisioning API/config files, dashboards defined in JSON/YAML in the repo) — not built by clicking in the Grafana UI
- **Security checks** → SonarQube + Trivy run automatically as pipeline stages, not run manually before a demo
- The only manual actions in this entire project's lifecycle: (1) user supplies AWS credentials + `.pem` key (`devops-semester-project.pem`), (2) user runs `./bootstrap.sh` (`terraform apply`) once, (3) user pushes code to trigger the pipeline. Everything else — including any "chaos/failover" demonstration — must be a scripted job Jenkins or a cron/Ansible job can run on demand, not something typed live.

---

## 1. Compute Topology
1. **Tooling Host**: 1x EC2 `m7i-flex.large`, Ubuntu 22.04/24.04/26.04 LTS, 30GB gp3 EBS — runs Jenkins, SonarQube, Trivy, Prometheus, Grafana, Loki, Nginx reverse proxy.
2. **Kubernetes Cluster** (self-managed, open-source, kubeadm-based):
   - 1x control-plane node (`t3.small` recommended for headroom)
   - 2x worker nodes (`t3.micro`)
   - CNI: Flannel (or Calico) — installed automatically as part of cluster bootstrap automation
   - Ingress: Nginx Ingress Controller — installed via Helm, triggered automatically, not manually applied

**Cost transparency (documented in README, not hidden):** AWS Free Tier's 750 hrs/month is shared across all `t2/t3.micro` instances combined. Running 3 cluster nodes continuously exceeds that pool; at ~$0.0104/hr per `t3.micro` this totals roughly $22–25/month for the cluster if left running — still low. If cost matters, provide an automated (not manual) start/stop mechanism: a scheduled Lambda or a simple cron-triggered script using the AWS CLI/Terraform that stops/starts the cluster instances on a schedule — this itself must be automated, not something the user remembers to click.

---

## 2. Infrastructure as Code (Terraform) — the single entry point
One `terraform apply` must provision:
- VPC, subnets, route tables, security groups
- 4 EC2 instances (tooling host + 3 cluster nodes) with correct AMI, instance type, EBS volumes (or support importing/targeting pre-created EC2 instances if supplied via `terraform.tfvars`)
- 2x Elastic IPs (tooling host + cluster ingress point)
- RDS PostgreSQL (`db.t3.micro`, Free Tier)
- S3 bucket (+ DynamoDB table for Terraform state locking)
- IAM roles/instance profiles (least privilege, one per host type)
- **Terraform `remote-exec`/`local-exec` provisioners (or a `null_resource` that triggers Ansible)** that automatically hand off to Ansible the moment each instance is up — so cluster bootstrap and tool installation begin without any manual trigger.

Terraform state itself lives in the S3 bucket with DynamoDB locking — set this up first, before anything else, as its own small bootstrap step (`infra/bootstrap-state/`) (this is the one piece of infra that has to exist before the rest, document clearly why).

---

## 3. Configuration Automation (Ansible)
All of the following must be Ansible playbooks/roles, version-controlled in the repo, idempotent, and triggered automatically by Terraform (or chained via a single `make bootstrap` / `./bootstrap.sh` entrypoint script that runs `terraform apply` then `ansible-playbook` with no manual steps in between):

### Playbook: `cluster-bootstrap.yml`
- Disables swap, sets sysctl/kernel module prerequisites on all 3 cluster nodes
- Installs `containerd`, `kubeadm`, `kubelet`, `kubectl` (pinned versions) on all 3 nodes
- Runs `kubeadm init` on the control-plane node (scripted, output parsed automatically)
- Extracts the join token/cert-hash and automatically runs `kubeadm join` on both worker nodes — no manual copy-pasting of join commands
- Installs Flannel/Calico CNI via `kubectl apply` executed by the playbook
- Installs Nginx Ingress Controller via Helm, executed by the playbook
- Copies `admin.conf` kubeconfig securely to the tooling host so Jenkins has cluster access — automated via `ansible.builtin.fetch`/`copy`, not manual `scp`

### Playbook: `tooling-host-setup.yml`
- Installs Docker, Jenkins (native), SonarQube (container + its own Postgres container), Trivy CLI, Prometheus, Grafana, Loki, Promtail, Nginx, `kubectl`, Helm, AWS CLI v2, Terraform CLI
- Writes Jenkins' initial configuration as code (see Section 4 — Jenkins Configuration as Code, not manual setup wizard clicking)
- Deploys `node-exporter` and `kube-state-metrics` into the Kubernetes cluster (via the kubeconfig copied above) so Prometheus has something to scrape — automated as part of this same playbook run
- Writes Prometheus scrape configs and Grafana dashboard JSON files (checked into the repo) into their respective config directories, so dashboards exist immediately on first boot — no manual dashboard building in the Grafana UI

---

## 4. Jenkins — Configuration as Code (no manual setup wizard)
- Use the **Jenkins Configuration as Code (JCasC) plugin** so Jenkins' entire setup (admin user, credentials store references, plugin list, pipeline job definitions) is defined in a YAML file checked into the repo and applied automatically on first boot.
- Required plugins (installed automatically via `plugins.txt` + JCasC, not the manual plugin manager UI): Pipeline, Git, SonarQube Scanner, Kubernetes CLI, Credentials Binding, Slack/Email notifications.
- Jenkins credentials (RDS creds, Docker registry creds, GitHub PAT, Slack webhook, kubeconfig) injected via the Credentials Binding plugin, sourced from AWS Secrets Manager or encrypted Ansible Vault — never typed into the Jenkins UI by hand.
- The pipeline job itself is defined via a `Jenkinsfile` in each service's directory (pipeline-as-code) and auto-discovered via a **Multibranch Pipeline** or **Pipeline** job configured through JCasC — so adding a new service automatically gets it a working pipeline with zero manual Jenkins job creation.

---

## 5. Microservices Architecture
| Service | Responsibility | Data Store |
|---|---|---|
| `auth-service` | Signup/login, JWT issuing | RDS PostgreSQL (schema: `auth`) |
| `product-service` | Product catalog, search | RDS PostgreSQL (schema: `catalog`) |
| `cart-service` | Cart management | Redis (in-cluster pod) |
| `order-service` | Order placement & history | RDS PostgreSQL (schema: `orders`) |
| `payment-service` | Mock/sandbox payment | — |
| `notification-service` | Email/SMS simulation | AWS SNS/SES |
| `api-gateway` | Entry point, routing | — (exposed via Nginx Ingress) |
| `frontend` | Customer-facing UI | — |

- Each service: `Dockerfile` + Kubernetes manifests (Deployment, Service, HPA, PodAntiAffinity, Secret references) — all applied automatically by Jenkins, never by hand.
- DB schema migrations: automated via a migration tool (Flyway/Alembic/Prisma Migrate depending on stack) run as a Jenkins pipeline stage before the new version goes live — not run manually against RDS.
- **Orchestration proof points**, all automated:
  - `replicas: 2+` with `podAntiAffinity` so pods spread across both workers — defined in the manifest, applied by the pipeline.
  - HPA defined in the manifest.
  - **Automated failover demonstration**: `scripts/chaos-failover-demo.sh` runs `kubectl drain` on a worker node, waits, verifies pods rescheduled via `kubectl get pods -o wide`, then uncordons the node — runnable with one command, not typed live from memory.

---

## 6. CI/CD Pipeline (Jenkinsfile — the full automated path)
Triggered automatically on push/PR merge to `main` (via webhook, configured as code through the Multibranch job in Section 4):

1. **Checkout**
2. **Lint + Unit Tests**
3. **SonarQube scan** (quality gate — fails build automatically if not met)
4. **DB migration check** (dry-run against a throwaway/staging schema)
5. **Build Docker image** (tagged with commit SHA)
6. **Trivy scan** (fails build automatically on HIGH/CRITICAL)
7. **Push image** to registry (Docker Hub or self-hosted registry container on tooling host)
8. **Deploy to Kubernetes** (`kubectl apply`/`helm upgrade`, using the kubeconfig Ansible already placed on the tooling host — no manual trigger)
9. **Run DB migrations** against RDS (automated migration tool run as part of this stage)
10. **Playwright E2E tests** against the live ingress URL
11. **Automated rollback**: if E2E tests fail, pipeline automatically runs `kubectl rollout undo` — no manual intervention needed to recover
12. **Notify** (Slack/email webhook) with pass/fail + dashboard links
13. Grafana/Loki reflect the new deployment automatically (Prometheus scrape + Promtail log collection require no manual step — they're already running and watching all pods cluster-wide)

---

## 7. Security / DevSecOps — fully pipeline-integrated
- **SonarQube**: SAST gate, Jenkins stage 3.
- **Trivy**: image scan, Jenkins stage 6. Also run against the Terraform code itself (`trivy config`) as an additional automated stage.
- **Kubernetes RBAC**: Jenkins' service account scoped via a Role/RoleBinding checked into the repo and applied automatically during cluster bootstrap — not `cluster-admin`.
- **Secrets**: AWS Secrets Manager or Ansible Vault for everything; Kubernetes Secrets populated automatically by the pipeline (e.g., via `kubectl create secret` in a pipeline stage pulling from Secrets Manager) — never hand-typed.
- **Any.Run**: optional, explicitly called out in the README as a manual/exploratory tool outside the automated pipeline.

---

## 8. Monitoring & Logging — provisioned as code, not built by hand
- **Prometheus**: scrape configs (targets: all microservices' `/metrics`, `kube-state-metrics`, `node-exporter`) defined in a YAML file in the repo, loaded automatically by the Ansible-installed Prometheus instance.
- **Grafana**: dashboards defined as JSON files in the repo, auto-provisioned via Grafana's provisioning directory (`/etc/grafana/provisioning/dashboards`) — they exist the moment Grafana starts, no manual dashboard building.
  - Minimum 3 dashboards: (1) per-service latency/error rate, (2) pod distribution + node resource usage, (3) RDS metrics via CloudWatch data source (data source itself also provisioned as code, not added manually in the UI).
- **Loki + Promtail**: Promtail deployed as a DaemonSet (via the same automated Helm/kubectl step in Ansible) so every pod's logs are collected automatically from the moment the cluster exists — no manual log shipping setup per service.

---

## 9. Testing
- Unit tests: automated, stage 2 of pipeline.
- **Playwright** E2E: automated, stage 10 of pipeline, runs against the live ingress URL after every deploy.

---

## 10. Frontend / UI Requirements
- Custom design system (not default Bootstrap/Material).
- **Lottie animations**: splash/load, add-to-cart, checkout success, empty states.
- Responsive (mobile + desktop).
- "System Architecture" page linking to Jenkins/SonarQube/Grafana, with a diagram of the real topology.
- React/Next.js or Vue, customized component styling — goes through the same automated pipeline as every other service.

---

## 11. One-Command Bootstrap (the actual deliverable experience)
```bash
./bootstrap.sh
# → runs terraform apply (provisions everything)
# → triggers ansible-playbook cluster-bootstrap.yml + tooling-host-setup.yml automatically
# → Jenkins comes up fully configured via JCasC, auto-discovers repos, pipelines run on first push
```

---

## 12. Demo Readiness Checklist
- [ ] `./bootstrap.sh` runs end-to-end with zero manual intervention
- [ ] Tooling host Elastic IP live; landing page auto-links everything
- [ ] Kubernetes cluster: 3 nodes `Ready`, confirmed via automated health-check script
- [ ] Jenkins pipeline: a trivial code push triggers lint → test → SonarQube → Trivy → build → deploy → E2E → live update, fully automatically, end-to-end
- [ ] Grafana dashboards + Loki logs already populated and visible without any manual setup
- [ ] `scripts/chaos-failover-demo.sh` runnable live to show automated pod rescheduling
- [ ] README: architecture diagram, port map, real cost breakdown, one-command bootstrap instructions, 5-minute demo script
- [ ] All secrets demo-safe before professor access

---

## 13. Deliverables
1. Monorepo with clear subfolder structure
2. Terraform modules: VPC, EC2 (tooling host + 3 cluster nodes), RDS, S3+DynamoDB (state), IAM, security groups
3. Ansible playbooks/roles: `cluster-bootstrap.yml`, `tooling-host-setup.yml`, plus shared roles
4. JCasC YAML + `plugins.txt` for Jenkins
5. Kubernetes manifests/Helm charts per service + shared infra (Ingress, `node-exporter`, `kube-state-metrics`, Promtail DaemonSet)
6. `Jenkinsfile` per service (plus shared pipeline library if applicable)
7. Prometheus scrape config + Grafana dashboard JSON files, checked into repo
8. `scripts/chaos-failover-demo.sh`
9. `bootstrap.sh` (and `Makefile`) as the single entrypoint
10. Architecture diagram (Mermaid/C4 in README)
11. `README.md`: full setup, port map, cost breakdown, one-command bootstrap, demo script
12. Live, working deployment reachable via Elastic IP(s)

---

## 14. Ownership Split (User vs. Automated / Agent)
- **User Responsibilities:**
  1. Ensure **WSL2 (Ubuntu)** is installed on Windows (required to run Ansible + `bootstrap.sh` locally, since Ansible does not run natively on Windows), OR run `bootstrap.sh` from a Linux control host.
  2. Provide **AWS CLI credentials** (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_DEFAULT_REGION`) with permissions for VPC, EC2, RDS, S3, DynamoDB, IAM, Secrets Manager, SNS/SES.
  3. Keep `devops-semester-project.pem` in `C:\Users\Sami Khan\Downloads\` (accessible in WSL2 at `/mnt/c/Users/Sami Khan/Downloads/devops-semester-project.pem` with `chmod 400`).
  4. Clarify whether the pre-created Ubuntu EC2 instance is for standalone testing or if Terraform should provision all 4 EC2 instances cleanly (recommended: let Terraform provision all 4 instances using the `devops-semester-project` key pair).
  5. Configure GitHub Webhook (pointing to `http://<TOOLING_HOST_EIP>:8080/github-webhook/`) once `./bootstrap.sh` outputs the Tooling Host Elastic IP (or use automated webhook creation via GitHub API using the local PAT).
- **Agent / Automation Responsibilities:**
  1. Initialize monorepo, configure git author (`Muhammad Sami <sp23-bse-039@cuiwah.edu.pk>`), and push all code cleanly without `Co-Authored-By` trailers or exposed secrets.
  2. Author all Terraform modules, Ansible playbooks (`cluster-bootstrap.yml`, `tooling-host-setup.yml`), JCasC configs, Kubernetes manifests, Prometheus/Grafana/Loki configs, all 8 microservices, Playwright E2E tests, `scripts/chaos-failover-demo.sh`, `bootstrap.sh`, and `README.md`.
