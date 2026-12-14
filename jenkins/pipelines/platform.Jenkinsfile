// Platform pipeline: IaC security scan + shared in-cluster resources.
// Triggered by every push (GitHub webhook) and once on Jenkins' first boot.
pipeline {
    agent any

    options {
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '20'))
        timeout(time: 30, unit: 'MINUTES')
    }

    stages {
        stage('Checkout') {
            steps {
                checkout scm
                script {
                    env.GIT_SHA = sh(returnStdout: true, script: 'git rev-parse --short=12 HEAD').trim()
                }
            }
        }

        stage('IaC Security Scan (Trivy config)') {
            steps {
                sh 'jenkins/scripts/trivy-config.sh'
            }
            post {
                always {
                    archiveArtifacts allowEmptyArchive: true, artifacts: 'reports/trivy-config*'
                }
            }
        }

        stage('Sync Kubernetes Secrets') {
            steps {
                withKubeConfig([credentialsId: 'kubeconfig-deployer']) {
                    sh 'jenkins/scripts/sync-k8s-secrets.sh'
                }
            }
        }

        stage('Deploy shared resources (Redis, Ingress)') {
            steps {
                withKubeConfig([credentialsId: 'kubeconfig-deployer']) {
                    sh 'jenkins/scripts/deploy-platform.sh'
                }
            }
        }

        stage('Cluster health') {
            steps {
                withKubeConfig([credentialsId: 'kubeconfig-chaos']) {
                    sh 'scripts/cluster-health.sh --allow-missing-services'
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
            cleanWs(deleteDirs: true, notFailBuild: true)
        }
    }
}
