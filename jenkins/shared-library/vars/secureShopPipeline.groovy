/**
 * SecureShop service pipeline (shared library). Each service's Jenkinsfile is
 * just:
 *
 *   @Library('secureshop') _
 *   secureShopPipeline(service: 'auth-service', dbSchema: 'auth')
 *
 * Options:
 *   service   (required) folder name under services/ and Kubernetes Deployment name
 *   dbSchema  (optional) Postgres schema; enables the migration check + migrate stages
 *
 * Stages: checkout -> lint+unit tests -> SonarQube + quality gate ->
 *         migration dry-run -> docker build -> Trivy -> push -> secrets ->
 *         migrate (RDS) -> deploy -> Playwright E2E -> auto-rollback -> notify
 *
 * All shell logic lives in jenkins/scripts/*.sh (versioned, testable, and run
 * without `set -x`, so secrets never reach the console log).
 */
def call(Map cfg) {
    if (!cfg.service) {
        error 'secureShopPipeline: "service" is required'
    }
    final String svc = cfg.service
    final String svcDir = "services/${svc}"
    final String dbSchema = cfg.get('dbSchema', '')

    pipeline {
        agent any

        options {
            disableConcurrentBuilds()
            buildDiscarder(logRotator(numToKeepStr: '20', artifactNumToKeepStr: '10'))
            timeout(time: 60, unit: 'MINUTES')
            ansiColor('xterm')
        }

        environment {
            SERVICE = "${svc}"
            SVC_DIR = "${svcDir}"
            DB_SCHEMA = "${dbSchema}"
        }

        stages {
            stage('Checkout') {
                steps {
                    checkout scm
                    script {
                        env.GIT_SHA = sh(returnStdout: true, script: 'git rev-parse --short=12 HEAD').trim()
                        env.IMAGE = "${env.SECURESHOP_REGISTRY}/secureshop/${svc}:${env.GIT_SHA}"
                        env.SVC_CHANGED = serviceChanged(svcDir) ? 'true' : 'false'
                        env.IS_DEPLOY_BRANCH = (env.BRANCH_NAME == 'main') ? 'true' : 'false'
                        currentBuild.description = "${env.GIT_SHA}" + (env.SVC_CHANGED == 'true' ? '' : ' (no changes - skipped)')
                        echo "Service ${svc} @ ${env.GIT_SHA} | changed=${env.SVC_CHANGED} | deploy=${env.IS_DEPLOY_BRANCH}"
                    }
                }
            }

            stage('Lint & Unit Tests') {
                when { environment name: 'SVC_CHANGED', value: 'true' }
                steps {
                    sh 'jenkins/scripts/test-service.sh "$SVC_DIR"'
                }
                post {
                    always {
                        junit allowEmptyResults: true, testResults: "${svcDir}/reports/junit.xml"
                    }
                }
            }

            stage('SonarQube Analysis') {
                when { environment name: 'SVC_CHANGED', value: 'true' }
                steps {
                    withSonarQubeEnv('sonarqube') {
                        sh 'jenkins/scripts/sonar-scan.sh "$SVC_DIR" "$GIT_SHA"'
                    }
                    timeout(time: 10, unit: 'MINUTES') {
                        waitForQualityGate abortPipeline: true
                    }
                }
            }

            stage('DB Migration Check') {
                when {
                    allOf {
                        environment name: 'SVC_CHANGED', value: 'true'
                        expression { return env.DB_SCHEMA?.trim() as boolean }
                    }
                }
                steps {
                    sh 'jenkins/scripts/migration-check.sh "$SVC_DIR" "$DB_SCHEMA"'
                }
            }

            stage('Build Image') {
                when { environment name: 'SVC_CHANGED', value: 'true' }
                steps {
                    sh '''
                        docker build --pull \
                          --label org.opencontainers.image.revision="$GIT_COMMIT" \
                          --label org.opencontainers.image.source="$GIT_URL" \
                          -t "$IMAGE" "$SVC_DIR"
                    '''
                }
            }

            stage('Trivy Image Scan') {
                when { environment name: 'SVC_CHANGED', value: 'true' }
                steps {
                    sh 'jenkins/scripts/trivy-image.sh "$IMAGE" "$SVC_DIR"'
                }
                post {
                    always {
                        archiveArtifacts allowEmptyArchive: true, artifacts: "${svcDir}/reports/trivy-*"
                    }
                }
            }

            stage('Push Image') {
                when {
                    allOf {
                        environment name: 'SVC_CHANGED', value: 'true'
                        environment name: 'IS_DEPLOY_BRANCH', value: 'true'
                    }
                }
                steps {
                    sh 'docker push "$IMAGE"'
                }
            }

            stage('Sync Kubernetes Secrets') {
                when {
                    allOf {
                        environment name: 'SVC_CHANGED', value: 'true'
                        environment name: 'IS_DEPLOY_BRANCH', value: 'true'
                    }
                }
                steps {
                    withKubeConfig([credentialsId: 'kubeconfig-deployer']) {
                        sh 'jenkins/scripts/sync-k8s-secrets.sh'
                    }
                }
            }

            stage('DB Migrate (RDS)') {
                when {
                    allOf {
                        environment name: 'SVC_CHANGED', value: 'true'
                        environment name: 'IS_DEPLOY_BRANCH', value: 'true'
                        expression { return env.DB_SCHEMA?.trim() as boolean }
                    }
                }
                steps {
                    sh 'jenkins/scripts/run-migrations.sh "$IMAGE" "$DB_SCHEMA"'
                }
            }

            stage('Deploy to Kubernetes') {
                when {
                    allOf {
                        environment name: 'SVC_CHANGED', value: 'true'
                        environment name: 'IS_DEPLOY_BRANCH', value: 'true'
                    }
                }
                steps {
                    withKubeConfig([credentialsId: 'kubeconfig-deployer']) {
                        sh 'jenkins/scripts/deploy-service.sh "$SERVICE" "$IMAGE"'
                    }
                }
            }

            stage('E2E Tests (Playwright)') {
                when {
                    allOf {
                        environment name: 'SVC_CHANGED', value: 'true'
                        environment name: 'IS_DEPLOY_BRANCH', value: 'true'
                    }
                }
                steps {
                    sh 'jenkins/scripts/e2e.sh "$CLUSTER_INGRESS_URL"'
                }
                post {
                    always {
                        junit allowEmptyResults: true, testResults: 'e2e/results/junit.xml'
                        publishHTML(target: [
                            reportName           : 'Playwright Report',
                            reportDir            : 'e2e/playwright-report',
                            reportFiles          : 'index.html',
                            allowMissing         : true,
                            alwaysLinkToLastBuild: true,
                            keepAll              : true
                        ])
                    }
                    failure {
                        echo 'E2E failed - rolling back automatically'
                        withKubeConfig([credentialsId: 'kubeconfig-deployer']) {
                            sh 'jenkins/scripts/rollback.sh "$SERVICE"'
                        }
                        script { env.ROLLED_BACK = 'true' }
                    }
                }
            }
        }

        post {
            always {
                withCredentials([string(credentialsId: 'slack-webhook', variable: 'SLACK_WEBHOOK_URL')]) {
                    sh "if [ -x jenkins/scripts/notify.sh ]; then jenkins/scripts/notify.sh '${currentBuild.currentResult}'; fi"
                }
            }
            cleanup {
                sh 'docker image rm "$IMAGE" >/dev/null 2>&1 || true'
                cleanWs(deleteDirs: true, notFailBuild: true)
            }
        }
    }
}
