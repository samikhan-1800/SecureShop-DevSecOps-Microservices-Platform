// Automated failover demonstration - runnable on demand from Jenkins
// ("Build with Parameters"), identical to running scripts/chaos-failover-demo.sh.
pipeline {
    agent any

    parameters {
        string(name: 'TARGET_NODE', defaultValue: '', description: 'Worker to drain. Empty = the worker currently running the most SecureShop pods.')
        string(name: 'HOLD_SECONDS', defaultValue: '30', description: 'How long to keep the node drained while traffic is probed.')
    }

    options {
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '20'))
        timeout(time: 20, unit: 'MINUTES')
    }

    stages {
        stage('Checkout') {
            steps {
                checkout scm
            }
        }

        stage('Drain a worker, verify rescheduling, uncordon') {
            steps {
                withKubeConfig([credentialsId: 'kubeconfig-chaos']) {
                    sh '''
                        scripts/chaos-failover-demo.sh \
                          --node "$TARGET_NODE" \
                          --hold "$HOLD_SECONDS" \
                          --probe-url "$CLUSTER_INGRESS_URL/api/health" \
                          --yes
                    '''
                }
            }
        }
    }

    post {
        always {
            // Belt and braces: never leave a worker cordoned.
            withKubeConfig([credentialsId: 'kubeconfig-chaos']) {
                sh 'scripts/chaos-failover-demo.sh --uncordon-all || true'
            }
        }
        cleanup {
            cleanWs(deleteDirs: true, notFailBuild: true)
        }
    }
}
