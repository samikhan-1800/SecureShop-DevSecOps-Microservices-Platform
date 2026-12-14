/**
 * True when the build must run the full pipeline for this service:
 *  - first build of the branch (nothing deployed yet), or
 *  - started by a person (manual "Build Now"), or
 *  - files under the service directory, the shared pipeline code or the
 *    pipeline scripts changed since the last successful build.
 * All 8 service jobs are triggered by one webhook; this keeps a push that
 * touches one service from rebuilding the other seven.
 */
boolean call(String serviceDir) {
    if (!env.GIT_PREVIOUS_SUCCESSFUL_COMMIT) {
        echo 'No previous successful build - running full pipeline.'
        return true
    }
    if (currentBuild.getBuildCauses('hudson.model.Cause$UserIdCause')) {
        echo 'Manually triggered - running full pipeline.'
        return true
    }
    def diff = sh(
        returnStatus: true,
        script: "git diff --quiet ${env.GIT_PREVIOUS_SUCCESSFUL_COMMIT} HEAD -- '${serviceDir}' jenkins/shared-library jenkins/scripts"
    )
    // git diff --quiet: 0 = no differences, 1 = differences, other = error (be safe: build)
    return diff != 0
}
