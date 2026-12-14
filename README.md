<div align="center">

# SecureShop

### DevSecOps Microservices Platform on AWS

An e-commerce platform made of **8 microservices** on a **self-managed Kubernetes cluster**.<br/>
It is provisioned with **one command**, and every `git push` is shipped through **security gates, automated tests and self-healing deploys**.

<br/>

[![Kubernetes](https://img.shields.io/badge/Kubernetes-1.36-326CE5?style=flat-square&logo=kubernetes&logoColor=white)](#tech-stack)
[![Terraform](https://img.shields.io/badge/Terraform-1.17-844FBA?style=flat-square&logo=terraform&logoColor=white)](#tech-stack)
[![Ansible](https://img.shields.io/badge/Ansible--core-2.20-EE0000?style=flat-square&logo=ansible&logoColor=white)](#tech-stack)
[![AWS](https://img.shields.io/badge/AWS-us--east--1-FF9900?style=flat-square)](#tech-stack)
[![Jenkins](https://img.shields.io/badge/CI%2FCD-Jenkins%20JCasC-D24939?style=flat-square&logo=jenkins&logoColor=white)](#cicd-pipeline)
[![Node.js](https://img.shields.io/badge/Node.js-24-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white)](#tech-stack)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs&logoColor=white)](#tech-stack)

[![Quality gate](https://img.shields.io/badge/Quality%20gate-SonarQube-4E9BCD?style=flat-square&logo=sonarqubeserver&logoColor=white)](#security)
[![Image scan](https://img.shields.io/badge/Image%20scan-Trivy%20HIGH%2FCRITICAL-1904DA?style=flat-square&logo=trivy&logoColor=white)](#security)
[![IaC](https://img.shields.io/badge/Infrastructure-100%25%20as%20code-2EA44F?style=flat-square)](#getting-started)
[![Secrets](https://img.shields.io/badge/Secrets-AWS%20Secrets%20Manager-DD344C?style=flat-square)](#security)
[![E2E](https://img.shields.io/badge/E2E-Playwright-2EAD33?style=flat-square)](#cicd-pipeline)
[![Rollback](https://img.shields.io/badge/Deploys-auto%20rollback-6F42C1?style=flat-square)](#cicd-pipeline)

<br/>

[**Architecture**](#architecture) · [**Tech stack**](#tech-stack) · [**Getting started**](#getting-started) · [**CI/CD**](#cicd-pipeline) · [**Security**](#security) · [**Setup guide (PDF)**](docs/SecureShop-AWS-Setup-Guide.pdf)

</div>

---

## Table of contents

1. [Overview](#overview)
   - [Highlights](#highlights)
   - [The automation rule](#the-automation-rule)
2. [Architecture](#architecture)
   - [System overview](#system-overview)
   - [Request flow](#request-flow)
   - [Provisioning flow](#provisioning-flow)
   - [Network and trust boundaries](#network-and-trust-boundaries)
   - [Power automation](#power-automation)
3. [Tech stack](#tech-stack)
   - [Cloud and infrastructure as code](#cloud-and-infrastructure-as-code)
   - [Containers and orchestration](#containers-and-orchestration)
   - [CI/CD and DevSecOps](#cicd-and-devsecops)
   - [Observability](#observability-tools)
   - [Backend](#backend)
   - [Frontend](#frontend)
   - [Testing and code quality](#testing-and-code-quality)
4. [Microservices](#microservices)
5. [Repository structure](#repository-structure)
6. [Getting started](#getting-started)
   - [Prerequisites](#prerequisites)
   - [Bootstrap](#bootstrap)
   - [Configuration](#configuration)
   - [Credentials and URLs](#credentials-and-urls)
   - [Make targets](#make-targets)
7. [CI/CD pipeline](#cicd-pipeline)
8. [Security](#security)
9. [Observability](#observability)
10. [Power management and cost](#power-management-and-cost)
11. [Port map](#port-map)
12. [Demo script](#demo-script)
13. [Troubleshooting](#troubleshooting)
14. [Known limitations](#known-limitations)

---

## Overview

SecureShop is a working online shop with sign-up, a product catalogue, a cart, checkout with test card payments, order history and e-mail notifications. The shop itself is the vehicle; the real subject is the platform underneath. It shows how a team can take code from a `git push` to production on AWS with no manual steps, while security, quality and reliability are enforced on every change.

### Highlights

| | |
|---|---|
| **One-command platform** | `./bootstrap.sh` creates the state backend, network, 3-node Kubernetes cluster, RDS, secrets, IAM and monitoring, then configures every tool. |
| **Security gates on every push** | Lint, unit tests, the SonarQube quality gate, a Prisma migration dry-run, a Trivy image scan and a Trivy IaC scan. Any failure stops the pipeline. |
| **Self-healing deploys** | Rolling updates with zero unavailable pods. The Playwright E2E suite runs against the live cluster, and a failure rolls back automatically. |
| **High availability** | Every service runs at least 2 replicas with podAntiAffinity, a PodDisruptionBudget and an HPA. The included chaos demo drains a node live. |
| **Zero secrets in Git or UIs** | Every password is generated randomly and lives in AWS Secrets Manager. The pipeline copies them into Kubernetes, and JCasC reads them from root-only files. |
| **Observability as code** | Prometheus, Grafana, Loki and Grafana Alloy, with 4 provisioned dashboards (including RDS via CloudWatch) and alert rules. |
| **One power switch** | Starting or stopping the tooling host starts or stops the whole platform (EventBridge + Step Functions). |

### The automation rule

> [!IMPORTANT]
> **Nothing is configured by hand.** The only manual steps are:
> 1. Create the tooling EC2 instance and attach an IAM role to it.
> 2. Run `./bootstrap.sh` once.
> 3. Push code.
>
> Everything else is code in this repository: Terraform, Ansible, Jenkins (JCasC + Job DSL), SonarQube (configured through its API), Grafana dashboards and Kubernetes manifests.

---

## Architecture

### System overview

```mermaid
flowchart LR
    dev(["👩‍💻 Developer"])
    shopper(["🛒 Shopper"])
    gh[("GitHub")]

    subgraph tooling["🛠️ Tooling host · m7i-flex.large · Elastic IP"]
        direction TB
        subgraph cicd["Delivery"]
            direction TB
            jenkins["Jenkins<br/>JCasC · shared library"]
            sonar["SonarQube"]
            trivy["Trivy"]
            registry[("Image registry")]
        end
        subgraph obs["Observability"]
            direction TB
            prom["Prometheus"]
            loki["Loki"]
            grafana["Grafana"]
        end
    end

    subgraph cluster["☸️ Kubernetes 1.36 · 1 control plane + 2 workers"]
        direction TB
        ingress["Ingress NGINX<br/>Elastic IP"]
        subgraph edge["Edge"]
            direction LR
            fe["frontend<br/>Next.js"]
            gw["api-gateway"]
        end
        subgraph backend["Backend services · ≥ 2 replicas each"]
            direction LR
            auth["auth"]
            product["product"]
            cart["cart"]
            order["order"]
            payment["payment"]
            notify["notification"]
        end
        redis[("Redis")]
        agents["node-exporter · kube-state-metrics · Alloy"]
    end

    subgraph managed["☁️ AWS managed services"]
        direction TB
        rds[("RDS PostgreSQL 17")]
        secrets{{"Secrets Manager"}}
        sns{{"SNS"}}
        power{{"EventBridge +<br/>Step Functions"}}
    end

    dev -- "git push" --> gh -- "webhook" --> jenkins
    jenkins --> sonar & trivy
    jenkins -- "push" --> registry
    jenkins == "deploy" ==> ingress
    secrets -. "credentials" .-> jenkins

    shopper == "HTTP" ==> ingress
    ingress -- "/" --> fe
    ingress -- "/api" --> gw
    gw --> backend
    backend --> rds
    backend --> redis
    backend --> sns
    registry -. "pull images" .-> backend

    agents -- "metrics" --> prom
    agents -- "logs" --> loki
    prom & loki --> grafana
    power -. "start / stop" .-> cluster

    classDef actor fill:#16131C,stroke:#16131C,color:#FFFFFF
    classDef svc fill:#FFFFFF,stroke:#5B6B8C,color:#14213D
    classDef data fill:#E8F6EE,stroke:#2F9A5A,color:#123524
    classDef aws fill:#FDEFF3,stroke:#DD344C,color:#4A0E1A
    classDef toolGroup fill:#EEF4FF,stroke:#3B6FD8,stroke-width:2px,color:#14213D
    classDef k8sGroup fill:#EEF3FC,stroke:#326CE5,stroke-width:2px,color:#14213D
    classDef awsGroup fill:#FFF7EC,stroke:#FF9900,stroke-width:2px,color:#232F3E
    classDef inner fill:#FFFFFF,stroke:#9AA8C7,stroke-dasharray:4 3,color:#14213D

    class dev,shopper actor
    class jenkins,sonar,trivy,prom,loki,grafana,ingress,fe,gw,auth,product,cart,order,payment,notify,agents svc
    class registry,redis,rds,gh data
    class secrets,sns,power aws
    class tooling toolGroup
    class cluster k8sGroup
    class managed awsGroup
    class cicd,obs,edge,backend inner
```

### Request flow

How a checkout travels through the system. The browser only ever holds an HttpOnly session cookie. The internal services trust identity only when it arrives with the gateway's internal token.

```mermaid
sequenceDiagram
    autonumber
    actor U as Shopper
    participant I as Ingress NGINX
    participant G as api-gateway
    participant O as order-service
    participant C as cart-service
    participant P as payment-service
    participant N as notification-service
    participant DB as RDS PostgreSQL
    participant S as Amazon SNS

    U->>I: POST /api/orders (cookie ss_token)
    I->>G: forward
    G->>G: verify JWT · Origin check · rate limit<br/>strip spoofed x-user-* headers
    G->>O: POST /orders + x-user-id + x-internal-token
    O->>C: GET cart (internal)
    C-->>O: items + prices
    O->>DB: INSERT order (PENDING)
    O->>P: charge card (internal)
    P-->>O: approved · last4 only
    O->>DB: UPDATE order → PAID
    O->>C: clear cart
    O->>N: order confirmation
    N->>S: publish e-mail
    O-->>G: 201 order
    G-->>U: 201 order (success animation)
```

### Provisioning flow

What `./bootstrap.sh` does. It is idempotent, so you can re-run it at any time and it resumes where it stopped.

```mermaid
flowchart LR
    A(["./bootstrap.sh"]) --> B["Install tools<br/>Terraform · AWS CLI · Ansible"]
    B --> C["State backend<br/>S3 + DynamoDB lock"]
    C --> D["terraform apply"]
    D --> E["AWS resources<br/>subnets · SGs · 3 nodes · EIP<br/>RDS · Secrets · IAM · SNS · power"]
    E --> F["Ansible<br/>cluster-bootstrap.yml"]
    F --> G["kubeadm · containerd · Flannel<br/>Ingress · metrics-server · RBAC"]
    G --> H["Ansible<br/>tooling-host-setup.yml"]
    H --> I["Docker · registry · SonarQube API<br/>Jenkins JCasC · monitoring · NGINX<br/>GitHub webhook"]
    I --> J(["Jenkins builds<br/>all 8 services"])

    classDef step fill:#EEF4FF,stroke:#3B6FD8,color:#14213D
    classDef io fill:#16131C,stroke:#16131C,color:#FFFFFF
    classDef aws fill:#FFF7EC,stroke:#FF9900,color:#232F3E
    class B,C,D,F,H step
    class A,J io
    class E,G,I aws
```

### Network and trust boundaries

```mermaid
flowchart LR
    internet(("🌐 Internet"))

    subgraph sgT["SG tooling"]
        T["Tooling host<br/>NGINX :80"]
    end
    subgraph sgC["SG cluster · public subnets"]
        direction TB
        CP["Control plane<br/>Ingress :80 · API :6443"]
        W1["Worker 1"]
        W2["Worker 2"]
    end
    subgraph sgR["SG rds · private subnets"]
        R[("RDS :5432")]
    end

    internet -- ":80 tools" --> T
    internet -- ":80 shop" --> CP
    T -- ":22 · :6443 · :9100" --> sgC
    sgC -- ":5000 images · :3100 logs" --> T
    sgC -- ":5432" --> R
    T -- ":5432" --> R

    classDef sg fill:#F6F3EE,stroke:#8A8172,stroke-dasharray:5 4,color:#16131C
    classDef node fill:#FFFFFF,stroke:#326CE5,color:#14213D
    classDef db fill:#E8F6EE,stroke:#2F9A5A,color:#123524
    classDef net fill:#16131C,stroke:#16131C,color:#FFFFFF
    class sgT,sgC,sgR sg
    class T,CP,W1,W2 node
    class R db
    class internet net
```

### Power automation

The tooling host is the platform's main switch. No time-based schedule exists.

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Running
    Running --> Stopping: tooling host stopped
    Stopping --> Off: nodes + RDS stopped
    Off --> Starting: tooling host started
    Starting --> Running: nodes + RDS started
    Off --> Off: AWS auto-starts RDS after 7 days → stopped again

    note right of Starting
        Each step waits until the resource
        accepts the action and re-checks
        the tooling host's state first
    end note
```

---

## Tech stack

### Cloud and infrastructure as code

![AWS EC2](https://img.shields.io/badge/AWS%20EC2-FF9900?style=for-the-badge)
![Amazon RDS](https://img.shields.io/badge/Amazon%20RDS-527FFF?style=for-the-badge)
![Secrets Manager](https://img.shields.io/badge/Secrets%20Manager-DD344C?style=for-the-badge)
![Amazon SNS](https://img.shields.io/badge/Amazon%20SNS-E7157B?style=for-the-badge)
![EventBridge](https://img.shields.io/badge/EventBridge-E7157B?style=for-the-badge)
![Step Functions](https://img.shields.io/badge/Step%20Functions-E7157B?style=for-the-badge)
![CloudWatch](https://img.shields.io/badge/CloudWatch-E7157B?style=for-the-badge)
![S3 + DynamoDB](https://img.shields.io/badge/S3%20%2B%20DynamoDB%20state-3F8624?style=for-the-badge)
![IAM](https://img.shields.io/badge/IAM%20least%20privilege-DD344C?style=for-the-badge)
![Terraform](https://img.shields.io/badge/Terraform-844FBA?style=for-the-badge&logo=terraform&logoColor=white)
![Ansible](https://img.shields.io/badge/Ansible-EE0000?style=for-the-badge&logo=ansible&logoColor=white)
![Ubuntu](https://img.shields.io/badge/Ubuntu-E95420?style=for-the-badge&logo=ubuntu&logoColor=white)
![Bash](https://img.shields.io/badge/Bash-4EAA25?style=for-the-badge&logo=gnubash&logoColor=white)
![Make](https://img.shields.io/badge/Make-6D00CC?style=for-the-badge&logo=make&logoColor=white)

### Containers and orchestration

![Kubernetes](https://img.shields.io/badge/Kubernetes%20(kubeadm)-326CE5?style=for-the-badge&logo=kubernetes&logoColor=white)
![containerd](https://img.shields.io/badge/containerd-575757?style=for-the-badge&logo=containerd&logoColor=white)
![Flannel](https://img.shields.io/badge/Flannel%20CNI-0E83C8?style=for-the-badge)
![Helm](https://img.shields.io/badge/Helm-0F1689?style=for-the-badge&logo=helm&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white)
![Ingress NGINX](https://img.shields.io/badge/Ingress%20NGINX-009639?style=for-the-badge&logo=nginx&logoColor=white)
![HPA](https://img.shields.io/badge/HPA%20%2B%20PDB-326CE5?style=for-the-badge&logo=kubernetes&logoColor=white)

### CI/CD and DevSecOps

![Jenkins](https://img.shields.io/badge/Jenkins-D24939?style=for-the-badge&logo=jenkins&logoColor=white)
![JCasC](https://img.shields.io/badge/JCasC%20%2B%20Job%20DSL-D24939?style=for-the-badge&logo=jenkins&logoColor=white)
![SonarQube](https://img.shields.io/badge/SonarQube-4E9BCD?style=for-the-badge&logo=sonarqubeserver&logoColor=white)
![Trivy](https://img.shields.io/badge/Trivy-1904DA?style=for-the-badge&logo=trivy&logoColor=white)
![GitHub](https://img.shields.io/badge/GitHub%20webhooks-181717?style=for-the-badge&logo=github&logoColor=white)
![Git](https://img.shields.io/badge/Git-F05032?style=for-the-badge&logo=git&logoColor=white)
![Chaos](https://img.shields.io/badge/Chaos%20failover%20demo-6F42C1?style=for-the-badge)

### Observability tools

![Prometheus](https://img.shields.io/badge/Prometheus-E6522C?style=for-the-badge&logo=prometheus&logoColor=white)
![Grafana](https://img.shields.io/badge/Grafana-F46800?style=for-the-badge&logo=grafana&logoColor=white)
![Loki](https://img.shields.io/badge/Loki-F46800?style=for-the-badge&logo=grafana&logoColor=white)
![Grafana Alloy](https://img.shields.io/badge/Grafana%20Alloy-F46800?style=for-the-badge&logo=grafana&logoColor=white)
![node-exporter](https://img.shields.io/badge/node--exporter-E6522C?style=for-the-badge&logo=prometheus&logoColor=white)
![kube-state-metrics](https://img.shields.io/badge/kube--state--metrics-326CE5?style=for-the-badge&logo=kubernetes&logoColor=white)
![Pino](https://img.shields.io/badge/Pino%20JSON%20logs-687634?style=for-the-badge&logo=pino&logoColor=white)

### Backend

![Node.js](https://img.shields.io/badge/Node.js%2024-5FA04E?style=for-the-badge&logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Express](https://img.shields.io/badge/Express%205-000000?style=for-the-badge&logo=express&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-2D3748?style=for-the-badge&logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL%2017-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-FF4438?style=for-the-badge&logo=redis&logoColor=white)
![Zod](https://img.shields.io/badge/Zod-3E67B1?style=for-the-badge&logo=zod&logoColor=white)
![JWT](https://img.shields.io/badge/JWT-000000?style=for-the-badge&logo=jsonwebtokens&logoColor=white)

### Frontend

![Next.js](https://img.shields.io/badge/Next.js%2016-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React%2019-087EA4?style=for-the-badge&logo=react&logoColor=white)
![Lottie](https://img.shields.io/badge/Lottie-00DDB3?style=for-the-badge&logo=lottiefiles&logoColor=white)
![Design system](https://img.shields.io/badge/Custom%20design%20system-16131C?style=for-the-badge)

### Testing and code quality

![Jest](https://img.shields.io/badge/Jest-C21325?style=for-the-badge&logo=jest&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright%20E2E-2EAD33?style=for-the-badge)
![ESLint](https://img.shields.io/badge/ESLint-4B32C3?style=for-the-badge&logo=eslint&logoColor=white)
![SonarQube gate](https://img.shields.io/badge/Quality%20gate-4E9BCD?style=for-the-badge&logo=sonarqubeserver&logoColor=white)
![Trivy config](https://img.shields.io/badge/Trivy%20IaC%20scan-1904DA?style=for-the-badge&logo=trivy&logoColor=white)

---

## Microservices

| Service | Port | Data | Responsibility |
|---|---|---|---|
| [**frontend**](services/frontend) | 3000 | - | Next.js storefront with a custom design system, Lottie animations and a live `/architecture` page |
| [**api-gateway**](services/api-gateway) | 8080 | - | Single public entry point: JWT session cookie, Origin check, rate limits, header sanitising, `/api/health` |
| [**auth-service**](services/auth-service) | 3001 | PostgreSQL `auth` | Sign-up, login (bcrypt), signed JWTs |
| [**product-service**](services/product-service) | 3002 | PostgreSQL `catalog` | Catalogue, search, categories (seeded by a migration) |
| [**cart-service**](services/cart-service) | 3003 | Redis | Per-user carts with a 7-day TTL, priced live from product-service |
| [**order-service**](services/order-service) | 3004 | PostgreSQL `orders` | Checkout workflow: pending → charge → paid / failed → clear cart → notify |
| [**payment-service**](services/payment-service) | 3005 | - | Test-card processor (Luhn, expiry, approve/decline); stores only the last 4 digits |
| [**notification-service**](services/notification-service) | 3006 | Amazon SNS | Order confirmation e-mails |

Every service exposes `/metrics`, `/health/live` and `/health/ready`, writes structured JSON logs, and ships with its own `Dockerfile`, `Jenkinsfile`, `k8s/deployment.yaml` (Deployment, Service, HPA and PDB) and unit tests.

---

## Repository structure

```text
.
├── bootstrap.sh                 # the one command: tools → state → terraform → ansible
├── Makefile                     # day-2 shortcuts (health, chaos, start/stop, secrets…)
├── terraform/                   # all AWS resources; hands off to Ansible automatically
│   ├── bootstrap-state/         # S3 state bucket + DynamoDB lock table
│   └── modules/                 # network · compute · rds · secrets · iam · power
├── ansible/
│   ├── cluster-bootstrap.yml    # kubeadm cluster, Flannel, Ingress, RBAC
│   ├── tooling-host-setup.yml   # Jenkins, SonarQube, Trivy, registry, monitoring, NGINX
│   └── roles/
├── jenkins/
│   ├── casc/                    # Jenkins Configuration as Code + Job DSL
│   ├── plugins.txt
│   ├── shared-library/          # secureShopPipeline: the pipeline used by every service
│   ├── pipelines/               # platform, chaos and health jobs
│   └── scripts/                 # pipeline steps: test, scan, migrate, deploy, rollback, e2e
├── services/                    # 8 services, each with Dockerfile, Jenkinsfile, k8s/, tests/
├── k8s/                         # cluster manifests (namespaces, RBAC) + platform (Redis, Ingress)
├── monitoring/                  # Prometheus, Loki, Alloy, Grafana provisioning + dashboards
├── e2e/                         # Playwright suite run after every deploy
├── scripts/                     # chaos-failover-demo, cluster-health, platform-power
└── docs/                        # step-by-step AWS setup guide (PDF)
```

---

## Getting started

> [!TIP]
> For a click-by-click walkthrough of every AWS console step, see the **[AWS setup guide (PDF)](docs/SecureShop-AWS-Setup-Guide.pdf)**.

### Prerequisites

| Requirement | Details |
|---|---|
| AWS account | us-east-1, and an EC2 vCPU quota of at least 8 (*Running On-Demand Standard instances*) |
| Tooling host | Ubuntu 24.04+ EC2 instance (m7i-flex.large) with an Elastic IP |
| IAM role on the tooling host | `AdministratorAccess`. Terraform reads it through IMDSv2, so no access keys are stored on disk |
| GitHub fine-grained token | This repository only: *Contents: Read-only*, *Webhooks: Read and write* |

### Bootstrap

On the tooling host:

```bash
git clone https://github.com/samikhan-1800/SecureShop-DevSecOps-Microservices-Platform.git secureshop
cd secureshop

read -rsp "GitHub token: " GITHUB_TOKEN; echo; export GITHUB_TOKEN
./bootstrap.sh --plan     # optional: preview what Terraform will create
./bootstrap.sh            # about 25-30 min on the first run; safe to re-run
```

When it finishes, the script prints every URL. Jenkins then builds all 8 services from GitHub, and the storefront is live about 15-20 minutes later.

| Flag | Purpose |
|---|---|
| `--tools-only` | Install Terraform, AWS CLI and Ansible only. No AWS access is needed |
| `--plan` | Show the Terraform plan and stop |
| `--destroy` | Remove everything Terraform created. The tooling host and the state bucket are kept |

### Configuration

| Setting | How | Default |
|---|---|---|
| Slack notifications | `export SLACK_WEBHOOK_URL=…` before bootstrap | off |
| Order e-mails | `export NOTIFICATION_EMAIL=…` (confirm the SNS e-mail you receive) | off |
| Node sizes, worker count, allowed CIDRs | `terraform/terraform.tfvars` ([example](terraform/terraform.tfvars.example)) | t3.small, 2 workers, `0.0.0.0/0` |
| Power follows the tooling host | `power_follows_tooling_host` | `true` |

### Credentials and URLs

```bash
make urls      # every URL, from Terraform outputs
make secrets   # every generated password, from AWS Secrets Manager
```

| Tool | URL | User |
|---|---|---|
| Storefront | `storefront_url` output (the ingress Elastic IP) | sign up |
| Jenkins | `http://<tooling-ip>/jenkins/` | `admin` |
| SonarQube | `http://<tooling-ip>/sonarqube/` | `admin` |
| Grafana | `http://<tooling-ip>/grafana/` | `admin` |
| Prometheus | `http://<tooling-ip>/prometheus/` | `admin` (basic auth) |

### Make targets

| Target | Description |
|---|---|
| `make bootstrap` / `plan` / `destroy` | Wrappers around `bootstrap.sh` |
| `make health` | Node readiness, deployment availability and spread, `/api/health` |
| `make chaos` | Live node-failure demo with measured availability |
| `make start` / `stop` / `power-status` | Manual power control of the nodes and RDS |
| `make urls` / `secrets` | Platform URLs and generated credentials |
| `make lint` / `test` / `e2e` | Run quality checks locally or against the live cluster |
| `make trivy-config` | Scan Terraform, Kubernetes and Dockerfiles for misconfiguration |

---

## CI/CD pipeline

Each service has its own Jenkins multibranch job (`secureshop/<service>`). All of them use one shared-library pipeline, [`secureShopPipeline`](jenkins/shared-library/vars/secureShopPipeline.groovy), and a job builds only when its own service changed.

```mermaid
flowchart LR
    push(["git push"]) --> lint["Lint +<br/>unit tests"]
    lint --> sonar{"SonarQube<br/>quality gate"}
    sonar -- pass --> mig["Migration<br/>dry-run"]
    mig --> build["Docker<br/>build"]
    build --> trivy{"Trivy<br/>HIGH / CRITICAL"}
    trivy -- clean --> pushimg["Push to<br/>registry"]
    pushimg --> secrets["Sync K8s secrets<br/>from Secrets Manager"]
    secrets --> migrate["prisma migrate<br/>deploy on RDS"]
    migrate --> deploy["Rolling<br/>deploy"]
    deploy --> e2e{"Playwright<br/>E2E on live URL"}
    e2e -- pass --> ok(["✅ Notify"])
    e2e -- fail --> rb["Auto-rollback<br/>to previous revision"] --> bad(["❌ Notify"])
    sonar -- fail --> stop(["⛔ Stop"])
    trivy -- findings --> stop

    classDef gate fill:#FFF4E5,stroke:#D98A14,color:#3D2A00
    classDef step fill:#EEF4FF,stroke:#3B6FD8,color:#14213D
    classDef good fill:#E8F6EE,stroke:#2F9A5A,color:#123524
    classDef badc fill:#FDEBEC,stroke:#D1242F,color:#4A0E12
    class sonar,trivy,e2e gate
    class lint,mig,build,pushimg,secrets,migrate,deploy step
    class ok,push good
    class rb,bad,stop badc
```

| Stage | What it guarantees |
|---|---|
| Lint & unit tests | ESLint + `tsc --noEmit` and Jest with coverage (JUnit report archived) |
| SonarQube | The custom **SecureShop Gate** must pass. Jenkins waits for the webhook result |
| Migration dry-run | Prisma migrations apply cleanly to a throwaway Postgres and match the schema (no drift) |
| Trivy | No fixable HIGH or CRITICAL vulnerability in the image (JSON report archived) |
| Deploy | `maxUnavailable: 0` rolling update, then `kubectl rollout status`, with an automatic undo on timeout |
| E2E | 13 Playwright tests against the real ingress: API security, the full shopping journey, the architecture page |
| Rollback | A failed E2E run restores the exact previous ReplicaSet revision |

Platform-level jobs:
- **`secureshop/platform`** runs `trivy config` on all infrastructure code, then applies Redis and the Ingress.
- **`secureshop/chaos-failover-demo`** drains a worker and measures availability.
- **`secureshop/cluster-health`** runs every 15 minutes.

---

## Security

<table>
<tr><td valign="top" width="50%">

**Application**
- JWT (HS256, issuer and audience pinned) in an **HttpOnly, SameSite=Strict** cookie. No token is readable by JavaScript.
- Origin check on state-changing requests (CSRF).
- Rate limits: 300 requests/min per IP, 20/min on auth routes.
- The gateway strips spoofed `x-user-*` and `x-internal-token` headers. Services require the internal token.
- Only the last 4 card digits are stored. Passwords are hashed with bcrypt.

**Pipeline**
- SonarQube quality gate, Trivy image gate, Trivy IaC gate.
- Migration drift check before any database change.
- Secrets never printed. Scripts pass them through env files.

</td><td valign="top" width="50%">

**Kubernetes**
- The `secureshop` namespace enforces the **restricted** Pod Security Admission level.
- Non-root (uid 1000), read-only root filesystem, all capabilities dropped, seccomp `RuntimeDefault`.
- No service-account token mounted into application pods.
- Jenkins deploys through a **namespaced Role**, not cluster-admin.

**AWS**
- All secrets in Secrets Manager, generated randomly.
- Jenkins and Grafana assume a least-privilege runtime role.
- IMDSv2 required. EBS and RDS encrypted. RDS is private.
- State bucket: versioned, TLS-only, public access blocked.

</td></tr>
</table>

---

## Observability

Grafana is provisioned entirely from [`monitoring/grafana`](monitoring/grafana):

| Dashboard | Shows |
|---|---|
| **Services (latency & errors)** | Request rate, p95 latency and 5xx ratio per service; orders, payments and cart adds |
| **Cluster, nodes & pod distribution** | Node CPU and memory, pods per node (anti-affinity spread), HPA replicas, restarts |
| **RDS PostgreSQL (CloudWatch)** | CPU, connections, free storage, IOPS, latency |
| **Logs (Loki)** | Live logs from every pod via Grafana Alloy, filterable by service and level |

[Prometheus alert rules](monitoring/prometheus/rules/secureshop.rules.yml) fire on these conditions:
- **ServiceDown**
- **HighErrorRate**
- **SlowResponses**
- **NodeDown**
- **NodeMemoryPressure**
- **DiskAlmostFull**
- **DeploymentReplicasMismatch**

---

## Power management and cost

**The tooling host is the main switch** ([terraform/modules/power](terraform/modules/power/main.tf)).

| You do | AWS does automatically, within seconds |
|---|---|
| Start the tooling host | Starts the 3 Kubernetes nodes and RDS. The storefront is back in about 5–10 minutes |
| Stop the tooling host | Stops the 3 Kubernetes nodes and RDS |
| Leave it stopped for more than 7 days | AWS auto-starts stopped RDS databases. The workflow stops it again |
| Reboot the tooling host | Nothing changes |

Approximate us-east-1 on-demand prices. You pay compute only while the platform is on.

| Resource | Hourly while on | 24 × 7 / month | Example: 8 h/day |
|---|---|---|---|
| Tooling host · m7i-flex.large | $0.096 | ~$70 | ~$23 |
| 3 × t3.small Kubernetes nodes | $0.062 | ~$46 | ~$15 |
| RDS db.t3.micro (+ 20 GB storage, always billed) | $0.017 | ~$15 | ~$7 |
| EBS volumes (always billed) | | ~$7 | ~$7 |
| Public IPv4: 2 Elastic IPs (always) + 3 node IPs (while on) | ~$0.025 | ~$18 | ~$11 |
| Secrets Manager, S3, DynamoDB, SNS, CloudWatch, Step Functions | | ~$1 | ~$1 |
| **Total** | **~$0.20** | **~$157** | **~$64** |

> [!NOTE]
> t3.small, m7i-flex.large and db.t3.micro are free-tier eligible, so new-account credits absorb most of this. t3 instances use *unlimited* CPU credits by default, and sustained high CPU can add a small surcharge.

---

## Port map

| Host | Port | Service | Reachable from |
|---|---|---|---|
| Tooling host | 80 | NGINX → `/jenkins/` `/sonarqube/` `/grafana/` `/prometheus/` | `web_allowed_cidrs` |
| | 8080 · 9000 · 3000 · 9090 | Jenkins · SonarQube · Grafana · Prometheus | localhost only |
| | 5000 · 3100 | Docker registry · Loki push | cluster security group |
| Control plane | 80 | Ingress NGINX → `/` frontend, `/api` api-gateway | `web_allowed_cidrs` |
| | 6443 · 22 | Kubernetes API · SSH | tooling security group |
| All nodes | 9100 | node-exporter | tooling security group |
| RDS | 5432 | PostgreSQL | cluster + tooling security groups |

---

## Demo script

<details>
<summary><b>A 5-minute walkthrough for a live presentation</b> (click to expand)</summary>

1. **Storefront (1 min).** Show the splash animation, search and filters. Sign up, add to cart, check out with `4242 4242 4242 4242`, then open *My orders*. Show a decline with `4000 0000 0000 0002`.
2. **Architecture page (30 s).** Open `/architecture`: the live topology, the health board (refreshes every 5 s) and the tool links.
3. **Pipeline (1.5 min).** Edit a string in `services/frontend/src/app/page.tsx` and `git push`. Follow `secureshop/frontend` in Jenkins through tests → SonarQube → Trivy → deploy → E2E. Open the SonarQube project and the archived reports.
4. **Self-healing (1.5 min).** Run `secureshop/chaos-failover-demo`. A worker is drained, pods move, and the storefront stays up. Watch Grafana → *Cluster* while it runs.
5. **Observability (30 s).** Show service latency, RDS via CloudWatch, and logs filtered to `order-service`.

</details>

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| `No IAM role is attached` | Attach the role to the tooling host (EC2 → Actions → Security → Modify IAM role) |
| `VcpuLimitExceeded` | Request a quota increase for *Running On-Demand Standard instances* (at least 8) |
| `Error acquiring the state lock` | Make sure no other run is active, then `terraform -chdir=terraform force-unlock <ID>` |
| An Ansible task failed | Re-run `./bootstrap.sh`: Terraform re-runs the failed playbook and skips completed work |
| Storefront returns 404/503 | The first Jenkins builds are still running, or the platform started less than 10 minutes ago |
| Nodes or RDS didn't follow the tooling host | Step Functions → `secureshop-power` → Executions; fix the state with `make start` / `make stop` |

The [setup guide](docs/SecureShop-AWS-Setup-Guide.pdf) has a fuller troubleshooting table.

---

## Known limitations

- **No TLS or domain.** Everything is plain HTTP on the Elastic IPs. The next step would be a domain with cert-manager and Let's Encrypt.
- **Ingress NGINX** has been retired upstream; it is kept for simplicity on bare kubeadm. The migration path is the Gateway API.
- **Grafana Alloy** replaces Promtail, which reached end-of-life on 2026-03-02.
- **Builds run on the Jenkins built-in node.** Production setups would use ephemeral agents.
- **Flannel doesn't enforce NetworkPolicy.** Service trust is enforced in the application layer with the internal token. Calico would add network-level isolation.
- **Single control plane.** The chaos demo targets workers.
- **The image registry is plain HTTP**, reachable only from the cluster security group.
- **The tooling host's IAM role is broad (AdministratorAccess)**, because Terraform manages IAM. Only push code you trust.
- **Any.Run** dynamic analysis has no free API, so it remains a manual, optional step.

<div align="center">
<br/>

**SecureShop** · DevSecOps semester project · built entirely as code

</div>
