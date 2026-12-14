// Scheduled health check (every 15 minutes, configured in JCasC).
pipeline {
    agent any

    options {
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '50'))
        timeout(time: 5, unit: 'MINUTES')
    }

    stages {
        stage('Checkout') {
            steps {
                checkout scm
            }
        }
        stage('Cluster health') {
            steps {
                withKubeConfig([credentialsId: 'kubeconfig-chaos']) {
                    sh 'scripts/cluster-health.sh'
                }
            }
        }
    }

    post {
        failure {
            withCredentials([string(credentialsId: 'slack-webhook', variable: 'SLACK_WEBHOOK_URL')]) {
                sh "if [ -x jenkins/scripts/notify.sh ]; then jenkins/scripts/notify.sh FAILURE; fi"
            }
        }
        cleanup {
            cleanWs(deleteDirs: true, notFailBuild: true)
        }
    }
}
