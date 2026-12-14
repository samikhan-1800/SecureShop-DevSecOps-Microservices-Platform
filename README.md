# SecureShop: DevSecOps Microservices Platform

SecureShop is an e-commerce storefront made of **8 microservices**. They run on a **self-managed Kubernetes cluster on AWS**. One command sets up the whole platform, and from then on every `git push` deploys automatically. Each push goes through code-quality gates, vulnerability scans, database-migration checks and end-to-end tests, and a deploy that fails those tests is **rolled back automatically**.

> **The only manual steps.**
> 1. Create the tooling EC2 instance and attach an IAM role to it.
> 2. Run `./bootstrap.sh` once.
> 3. Push code.
>
> Terraform, Ansible, Jenkins (JCasC), SonarQube, the Grafana dashboards and the Kubernetes manifests are all set up from code.

---

## Architecture

```mermaid
flowchart LR
    dev([Developer]) -- git push --> gh[(GitHub)]
    user([Shopper]) -- HTTP :80 --> ing

    subgraph AWS["AWS us-east-1 · default VPC"]
      subgraph tooling["Tooling host · m7i-flex.large · EIP"]
        nginx[NGINX reverse proxy :80]
        jenkins[Jenkins + JCasC]
        sonar[SonarQube]
        trivy[Trivy]
        reg[(Registry :5000)]
        prom[Prometheus]
        graf[Grafana]
        loki[Loki]
        nginx --> jenkins & sonar & graf & prom
      end

      subgraph k8s["Kubernetes 1.36 (kubeadm) · 3 × t3.small · Flannel"]
        ing[Ingress NGINX · EIP] --> fe[frontend ×2]
        ing --> gw[api-gateway ×2]
        gw --> auth[auth ×2] & prod[product ×2] & cart[cart ×2] & ord[order ×2]
        cart --> redis[(Redis)]
        ord --> pay[payment ×2] & notif[notification ×2] & cart
        agents[node-exporter · kube-state-metrics · Alloy]
      end

      rds[(RDS PostgreSQL 17<br/>db.t3.micro · private)]
      sm[[Secrets Manager]]
      sns[[SNS]]
      power[[EventBridge + Step Functions<br/>power follows the tooling host]]
    end

    gh -- webhook --> nginx
    jenkins -- build · scan · push --> reg
    jenkins -- scoped kubeconfig --> k8s
    reg -. pull .-> k8s
    auth & prod & ord --> rds
    notif --> sns
    prom -- API-server proxy --> k8s
    agents -- logs --> loki
    graf --> prom & loki
    graf -- CloudWatch --> rds
    jenkins -- read secrets --> sm
```

### How one `git push` flows

```mermaid
flowchart LR
  A[Lint + unit tests] --> B[SonarQube quality gate] --> C[Prisma migration dry-run]
  C --> D[docker build] --> E[Trivy image scan] --> F[Push to registry]
  F --> G[Sync K8s secrets from Secrets Manager] --> H[prisma migrate deploy on RDS]
  H --> I[Rolling deploy · rollout status] --> J[Playwright E2E on live ingress]
  J -- fail --> K[Auto-rollback to previous revision]
  J -- pass --> L[Slack/notify]
  K --> L
```

Each service is a separate Jenkins multibranch job (`secureshop/<service>`), and all of them use one shared-library pipeline ([jenkins/shared-library/vars/secureShopPipeline.groovy](jenkins/shared-library/vars/secureShopPipeline.groovy)). A job only builds and deploys when files under its own service folder changed. The `secureshop/platform` job runs `trivy config` across all the Terraform, Kubernetes and Dockerfile code, and then applies the shared platform manifests (Redis and the Ingress).

---

## Repository layout

| Path | What it is |
|---|---|
| [bootstrap.sh](bootstrap.sh) | The one command. Installs the tools, creates the Terraform state backend and runs `terraform apply`, which then runs Ansible. |
| [terraform/](terraform/) | Subnets and security groups, 3 cluster nodes, the ingress EIP, RDS, Secrets Manager, IAM, SNS and the power automation (nodes and RDS follow the tooling host). It adopts the tooling host and runs Ansible itself. |
| [terraform/bootstrap-state/](terraform/bootstrap-state/) | The S3 state bucket (versioned, encrypted, TLS-only) and the DynamoDB lock table. |
| [ansible/cluster-bootstrap.yml](ansible/cluster-bootstrap.yml) | containerd, kubeadm init/join, Flannel, metrics-server and Ingress NGINX (Helm), RBAC, and the scoped kubeconfigs. |
| [ansible/tooling-host-setup.yml](ansible/tooling-host-setup.yml) | Docker, registry, Trivy, Prometheus/Grafana/Loki, SonarQube (set up through its API), Jenkins (JCasC + plugins), NGINX, in-cluster agents and the GitHub webhook. |
| [jenkins/](jenkins/) | `plugins.txt`, the JCasC template (credentials, tools and every job via Job DSL), the shared library, and the pipeline step scripts. |
| [services/](services/) | 7 Node 24 / TypeScript / Express 5 services and the Next.js 16 frontend. Each has its own Dockerfile, Jenkinsfile, k8s manifest and tests. |
| [k8s/](k8s/) | Cluster-level manifests (namespaces, RBAC, limits) and platform manifests (Redis, Ingress). |
| [monitoring/](monitoring/) | Prometheus config and rules, Loki, Grafana provisioning and 4 dashboards in JSON, plus Helm values for the in-cluster agents. |
| [e2e/](e2e/) | The Playwright suite that runs after every deploy: the API security checks and the full shopping journey. |
| [scripts/](scripts/) | `chaos-failover-demo.sh`, `cluster-health.sh` and `platform-power.sh`. |

---

## One-time setup

**Prerequisites**

You need an AWS account and the existing tooling instance: Ubuntu 24.04, m7i-flex.large, with an Elastic IP.

1. **Attach an IAM role to the tooling instance.**
   1. In the EC2 console, select the instance and choose **Actions → Security → Modify IAM role**.
   2. Pick a role that has `AdministratorAccess`.

   Terraform uses this role through IMDSv2, so no AWS keys are ever stored on disk. Jenkins and Grafana do **not** use this role. They assume a separate least-privilege runtime role that Terraform creates.
2. **Create a GitHub fine-grained token** for this repository with these permissions:
   - *Contents: Read-only*
   - *Webhooks: Read and write*
3. **SSH into the tooling host, clone the repo and run the bootstrap:**

```bash
export GITHUB_TOKEN=github_pat_xxx
git clone https://x-access-token:${GITHUB_TOKEN}@github.com/samikhan-1800/SecureShop-DevSecOps-Microservices-Platform.git secureshop
cd secureshop
git remote set-url origin https://github.com/samikhan-1800/SecureShop-DevSecOps-Microservices-Platform.git
./bootstrap.sh            # ~25 min the first time; idempotent afterwards
```

The last line of the output lists every URL. Jenkins then scans the repository and builds all 8 services. The storefront is live after about 15 more minutes.

**Optional environment variables**

| Variable | What it does |
|---|---|
| `SLACK_WEBHOOK_URL` | Pipeline notifications go to Slack. |
| `NOTIFICATION_EMAIL` | Subscribes the address to order e-mails sent through SNS. You have to confirm the subscription e-mail. |
| `terraform/terraform.tfvars` | Overrides defaults. See [terraform.tfvars.example](terraform/terraform.tfvars.example). |

**Credentials**

All credentials are generated randomly and kept in **AWS Secrets Manager** under `secureshop/platform`. To read them:

```bash
make secrets
```

`make help` lists every other target, including `health`, `chaos`, `start`, `stop`, `urls` and `destroy`.

---

## Port map

| Host | Port | Service | Exposure |
|---|---|---|---|
| Tooling host (EIP) | 80 | NGINX → `/jenkins/`, `/sonarqube/`, `/grafana/`, `/prometheus/` (basic auth) | `web_allowed_cidrs` |
| | 8080 | Jenkins | localhost only |
| | 9000 | SonarQube | localhost only |
| | 3000 | Grafana | localhost only |
| | 9090 | Prometheus | localhost only |
| | 3100 | Loki push API | cluster SG only |
| | 5000 | Docker registry | cluster SG only |
| | 9100 | node-exporter | localhost (scraped locally) |
| Control plane (ingress EIP) | 80 | Ingress NGINX (hostNetwork) → `/` frontend, `/api` api-gateway | `web_allowed_cidrs` |
| | 6443 | Kubernetes API | tooling SG only |
| | 22 | SSH (Ansible) | tooling SG only |
| All nodes | 9100 | node-exporter | tooling SG only |
| RDS | 5432 | PostgreSQL | cluster + tooling SGs, private subnets |

**In-cluster services**

All services are ClusterIP on port 80, mapped to these container ports:

| Service | Container port | Notes |
|---|---|---|
| frontend | 3000 | |
| api-gateway | 8080 | |
| auth | 3001 | schema `auth` |
| product | 3002 | schema `catalog` |
| cart | 3003 | uses Redis 6379 |
| order | 3004 | schema `orders` |
| payment | 3005 | |
| notification | 3006 | |

---

## Security controls

**Authentication and identity**
- **Session token:** a JWT (HS256, issuer and audience pinned) in an **HttpOnly, SameSite=Strict** cookie. JavaScript can never read the token.
- **CSRF:** the gateway refuses state-changing requests whose Origin header doesn't match the host.
- **Rate limits:** 300 requests per minute per IP, and 20 per minute on the auth routes.
- **Identity spoofing:** the gateway strips any `x-user-*` or `x-internal-token` header that comes in from outside. Services only trust identity headers that carry the internal token, because Flannel doesn't enforce NetworkPolicy.
- **Card data:** only the last 4 digits of a card are ever stored.

**Pipeline gates**
- SonarQube quality gate "SecureShop Gate".
- Trivy image gate: HIGH and CRITICAL findings fail the build (fixed vulnerabilities only).
- Trivy IaC gate on the platform job.
- Prisma migration drift check against a throwaway Postgres.

**Containers**
- Runtime images are non-root (uid 1000) with a read-only root filesystem.
- All Linux capabilities are dropped and the RuntimeDefault seccomp profile is applied.
- npm and corepack are removed from runtime images.
- The `secureshop` namespace enforces the **restricted** Pod Security Admission level.

**Least privilege**
- Jenkins deploys through a ServiceAccount bound to a **namespaced Role**, not cluster-admin.
- Chaos and health checks use a separate, narrow ClusterRole.
- Prometheus reads metrics through a read-only token.

**Secrets and AWS hardening**
- Secrets live in Secrets Manager. They are copied into Kubernetes Secrets by the pipeline and into Jenkins through 0400 files read by JCasC. They are never typed into a UI and never printed to build logs.
- IMDSv2 is enforced on every instance.
- EBS volumes and RDS are encrypted.
- RDS has no public access.
- The state bucket is TLS-only, versioned and blocks public access.

---

## Monitoring

Grafana is at `http://<tooling-ip>/grafana/` and is provisioned entirely from [monitoring/grafana/](monitoring/grafana/):

| Dashboard | Shows |
|---|---|
| **SecureShop: Services (latency & errors)** | Request rate, p95 latency and 5xx ratio per service, plus business counters (orders, payments, cart adds) |
| **SecureShop: Cluster, nodes & pod distribution** | Node CPU and memory, pods per node (shows the anti-affinity spread), HPA replicas, restarts |
| **SecureShop: RDS PostgreSQL (CloudWatch)** | CPU, connections, free storage, read/write IOPS and latency |
| **SecureShop: Logs (Loki)** | Live logs from every pod, shipped by Grafana Alloy, filterable by service and level |

Prometheus alert rules are in [monitoring/prometheus/rules/](monitoring/prometheus/rules/). They cover a service being down, a high error rate, slow responses, a node being down, node memory pressure, a disk filling up, and a deployment running fewer replicas than intended.

---

## Power: one switch for the whole platform

The **tooling host is the main switch**. Terraform creates EventBridge rules that watch its state and run a Step Functions workflow ([terraform/modules/power](terraform/modules/power/main.tf)):

| You do | AWS does automatically, within seconds |
|---|---|
| Start the tooling host (EC2 console, CLI, anything) | Starts the 3 Kubernetes nodes and RDS. Pods, Ingress and the storefront come back by themselves, in about 5–10 minutes (RDS is the slowest). |
| Stop the tooling host | Stops the 3 Kubernetes nodes and RDS. |
| Leave it stopped for more than 7 days | AWS restarts stopped RDS databases after 7 days. The workflow sees that event and stops RDS again. |

There is no time-based schedule: nothing stops while the tooling host is running. Before acting, the workflow waits until each resource can accept the action (for example, RDS can't be stopped while it is still starting), and it re-checks the tooling host's state first. So quickly toggling the host on and off always ends in the right final state. Rebooting the host changes nothing. To turn the behaviour off, set `power_follows_tooling_host = false`.

## Cost (us-east-1, on-demand, approximate)

You pay compute only while the tooling host (and so the platform) is on.

| Resource | Hourly while on | 24 × 7 / month | Example: 8 h/day |
|---|---|---|---|
| Tooling host, m7i-flex.large | $0.096 | ~$70 | ~$23 |
| 3 × t3.small cluster nodes | $0.062 | ~$46 | ~$15 |
| RDS db.t3.micro (+ 20 GB gp2, billed always) | $0.017 | ~$15 | ~$7 |
| EBS gp3: 3 × 20 GB + tooling disk (billed always) | | ~$7 | ~$7 |
| Public IPv4: 2 EIPs (billed always) + 3 node IPs (only while on) | ~$0.025 | ~$18 | ~$11 |
| Secrets Manager, S3, DynamoDB, SNS, CloudWatch, Step Functions | | ~$1 | ~$1 |
| **Total** | | **~$157** | **~$64** |

Notes on the estimate:
- t3.small, m7i-flex.large and db.t3.micro are free-tier eligible, so new-account credits cover most of this.
- `make stop` stops the cluster nodes and RDS while the tooling host stays on. `make start` brings them back.
- t3 instances default to *unlimited* CPU credits. Long periods of high CPU can add a small surcharge.

---|---|---|---|
| Tooling host, m7i-flex.large | $0.096 | ~$70 | ~$47 |
| 3 × t3.small cluster nodes | $0.062 | ~$46 | ~$30 |
| RDS db.t3.micro + 20 GB gp2 | $0.017 | ~$15 | ~$11 |
| EBS gp3: 3 × 20 GB + tooling disk | | ~$7 | ~$7 |
| Public IPv4 (2 EIPs + node IPs) | ~$0.025 | ~$18 | ~$12 |
| Secrets Manager, S3, DynamoDB, SNS, CloudWatch | | ~$1 | ~$1 |
| **Total** | | **~$157** | **~$108** |

Notes on the estimate:
- t3.small, m7i-flex.large and db.t3.micro are free-tier eligible, so new-account credits cover most of this.
- `make stop` stops the cluster nodes and RDS early. `make start` brings them back.
- t3 instances default to *unlimited* CPU credits. Long periods of high CPU can add a small surcharge.

---

## 5-minute demo script

1. **Storefront (1 min).** Open the storefront URL.
   - Show the splash animation, the search and the category filters.
   - Sign up, add a product (the cart animation plays), check out with `4242 4242 4242 4242` (the success animation plays), then open *My orders*.
   - Optionally, show a decline with `4000 0000 0000 0002`.
2. **Architecture page (30 s).** Open `/architecture`. Show the live topology, the service health board (it refreshes every 5 s), and the links to every tool.
3. **Pipeline (1.5 min).**
   1. Change a string in `services/frontend/src/app/page.tsx` and run `git push`.
   2. In Jenkins, `secureshop/frontend` starts from the webhook. Walk through the stages: tests → SonarQube gate → Trivy → push → deploy → Playwright E2E.
   3. Open the SonarQube project and the archived Trivy and Playwright reports.
4. **Self-healing (1.5 min).**
   1. Run the `secureshop/chaos-failover-demo` Jenkins job, or `make chaos`.
   2. A worker is cordoned and drained, and pods reschedule onto the other worker. The probe loop shows the storefront staying available.
   3. The node is uncordoned and the verdict prints the availability %.
   4. Watch it live in Grafana → *Cluster* (pods per node).
5. **Observability (30 s).** Show Grafana: *Services* latency, *RDS* via CloudWatch, and *Logs* filtered to `order-service`.

---

## Known limitations

- **No TLS or domain name.** Everything is served over plain HTTP on the Elastic IPs. Cookies are `SameSite=Strict` but not `Secure`. Adding a domain with cert-manager and Let's Encrypt is the next step.
- **Ingress NGINX** has been retired upstream; it is kept for its simplicity on a bare kubeadm cluster. The migration path is the Gateway API (for example, NGINX Gateway Fabric).
- **Grafana Alloy is used instead of Promtail**, which reached end-of-life on 2026-03-02.
- **Builds run on the Jenkins built-in node** on the tooling host. That is fine for one user, but a real setup would use ephemeral agents.
- **Flannel does not enforce NetworkPolicy.** Service-to-service trust is enforced in the application layer with the internal token. Switching the CNI to Calico would add network-level isolation.
- **Single control plane.** The chaos demo targets workers. Losing the control plane stops scheduling but not the running workloads.
- **The registry is plain HTTP** and reachable only from the cluster security group.
- **Any.Run** (dynamic malware analysis in the guidelines) has no free API, so it stays a manual, optional step.
- **IAM role attachment.** Attaching the role to the tooling instance is a one-time console step, in addition to creating the instance.
