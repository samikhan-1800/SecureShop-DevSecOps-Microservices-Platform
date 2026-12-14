# SecureShop - convenience targets. Run on the tooling host from the repo root.
# Everything here wraps the automated scripts; nothing is configured by hand.

SHELL := /bin/bash
SERVICES := auth-service product-service cart-service order-service payment-service notification-service api-gateway frontend
STOREFRONT = $(shell terraform -chdir=terraform output -raw storefront_url 2>/dev/null)

.PHONY: help bootstrap plan destroy health chaos start stop power-status secrets urls test lint e2e trivy-config

help: ## Show this help
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  \033[36m%-14s\033[0m %s\n", $$1, $$2}'

bootstrap: ## Provision + configure everything (needs GITHUB_TOKEN)
	./bootstrap.sh

plan: ## Show the Terraform plan only
	./bootstrap.sh --plan

destroy: ## Tear down the platform (keeps tooling host + state bucket)
	./bootstrap.sh --destroy

health: ## Cluster + service health report
	CLUSTER_INGRESS_URL=$(STOREFRONT) scripts/cluster-health.sh

chaos: ## Live node-failure demo (drains a worker, measures availability)
	CLUSTER_INGRESS_URL=$(STOREFRONT) scripts/chaos-failover-demo.sh

start: ## Start cluster nodes + RDS now (they also start with the tooling host)
	scripts/platform-power.sh start

stop: ## Stop cluster nodes + RDS now, keep the tooling host on
	scripts/platform-power.sh stop

power-status: ## Show power state of all platform resources
	scripts/platform-power.sh status

urls: ## Print every platform URL
	@terraform -chdir=terraform output

secrets: ## Print the generated credentials (from Secrets Manager)
	@aws secretsmanager get-secret-value --secret-id $$(terraform -chdir=terraform output -raw secret_name) \
	  --query SecretString --output text | jq 'del(.github_token, .slack_webhook_url)'

lint: ## Lint every service locally
	@for s in $(SERVICES); do echo "== $$s"; (cd services/$$s && npm ci --no-audit --no-fund >/dev/null && npm run lint) || exit 1; done

test: ## Unit-test every service locally
	@for s in $(SERVICES); do echo "== $$s"; (cd services/$$s && npm ci --no-audit --no-fund >/dev/null && npm run test:ci) || exit 1; done

e2e: ## Run the Playwright suite against the live storefront
	jenkins/scripts/e2e.sh $(STOREFRONT)

trivy-config: ## Scan Terraform/K8s/Dockerfiles for misconfigurations
	jenkins/scripts/trivy-config.sh
