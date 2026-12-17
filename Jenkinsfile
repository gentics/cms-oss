// The GIT repository for this pipeline lib is defined in the global Jenkins setting
@Library('jenkins-pipeline-library') import com.gentics.*

// Make the helpers aware of this jobs environment
JobContext.set(this)


final def gitCommitTag         = '[Jenkins | ' + env.JOB_BASE_NAME + ']';

final def helmRepositoryProd   = 'https://repo.gentics.com/repository/helm/';
final def helmRepositoryTest   = 'https://repo.gentics.com/repository/helm-snapshots/';

def branchName                 = null
def version                    = null
def helmVersion                = null
def pomVersion                 = null
def releaseVersion             = ""
def tagName                    = null
def dockerImageTag             = null
def runJUnitTests              = true

def imageHost                  = "push.docker.gentics.com"
def imageRepo                  = "docker-snapshots"
// Docker images: gentics/cms-oss contains the Apache licensed modules, gentics/cms additionally the modules from ee/
def dockerImages               = [
    [name: "gentics/cms-oss", dir: "cms-oss-server"],
    [name: "gentics/cms",     dir: "ee/cms-server"],
]
def helmRepository             = helmRepositoryProd;

pipeline {
    agent {
        kubernetes {
            label env.BUILD_TAG.take(63)
            defaultContainer 'build'
            yaml ocpWorker("""
apiVersion: v1
kind: Pod
metadata:
  labels:
    jenkinsbuild: true
spec:
  affinity:
    podAntiAffinity:
      preferredDuringSchedulingIgnoredDuringExecution:
      - weight: 100
        podAffinityTerm:
          labelSelector:
            matchExpressions:
            - key: jenkinsbuild
              operator: In
              values:
              - true
          topologyKey: kubernetes.io/hostname
  containers:
    - name: build
      image: docker.gentics.com/cms-oss/build-container:6.6
      resources:
        requests:
          cpu: '0'
          memory: '0'
        limits:
          cpu: '0'
          memory: '0'
    - name: docker
      image: docker:29.0.4-dind-rootless
      resources:
        limits:
          cpu: '0'
          memory: '0'
        requests:
          cpu: '0'
          memory: '0'
    - name: jnlp
      resources:
        limits:
          cpu: '0'
          memory: '0'
        requests:
          cpu: '0'
          memory: '0'
""")
        }
    }

    parameters {
        booleanParam(name: 'checkGitCommit',            defaultValue: false, description: 'If set to true, the current git revision is compared with the git revision of the last successful build. If they are equal, the build is skipped and env.BUILD_SKIPPED is set to true')
        booleanParam(name: 'runTests',                  defaultValue: true,  description: "Whether to run the unit tests. tests will be skipped for MR builds if there are no relevant changes.")
        booleanParam(name: 'runBaseLibTests',           defaultValue: false,  description: "Whether to run tests from the base-lib module.")
        booleanParam(name: 'skiporacle',                defaultValue: false, description: "Whether to skip base-lib tests with Oracle")
		booleanParam(name: 'skipmssql',                 defaultValue: false, description: "Whether to skip base-lib tests with MSSQL")
		booleanParam(name: 'skipmysql',                 defaultValue: false, description: "Whether to skip base-lib tests with MySQL")
		booleanParam(name: 'skipmariadb',               defaultValue: false, description: "Whether to skip base-lib tests with MariaDB")
        string(name:       'singleTest',                defaultValue: "",    description: "Only this test will be run. Example: com.gentics.contentnode.tests.validation.validator.impl.AttributeValidatorTest")
        booleanParam(name: 'integrationTests',          defaultValue: false,  description: "Whether to run integration tests.")
        booleanParam(name: 'deploy',                    defaultValue: false, description: "Deploy the Maven artifacts, push the docker image and push GIT commits and tags")
        booleanParam(name: 'deployTesting',             defaultValue: false, description: "Like deploy, but only the server image will be built and deployed to a different repository")
        booleanParam(name: 'install',                   defaultValue: false, description: "Install the Maven artifacts to the local repository (unless deploy or runReleaseBuild is true). If this is set, no tests will be executed (regardless of other settings).")
        booleanParam(name: 'runReleaseBuild',           defaultValue: false, description: "Do a release build including setting the release version, and adding GIT commits and a GIT tag (last two for releases only)")
        booleanParam(name: 'tagRelease',                defaultValue: true,  description: "Release: Whether to create a GIT tag")
        booleanParam(name: 'releaseWithNewChangesOnly', defaultValue: true,  description: "Release: Abort the build if there are no new changes")
        booleanParam(name: 'runDockerBuild',            defaultValue: true,  description: "Whether to build the docker image (use deploy to push it also).")
        booleanParam(name: 'omitScan',                  defaultValue: false, description: "Omit scanning the docker images")
        booleanParam(name: 'runHelmBuild',              defaultValue: false, description: "Whether to run the helm build steps.")
        string(name:       'forceVersion',              defaultValue: "",  description: "If not empty, the build/release will be done using this POM version")
        string(name:       'sourceBranch',              defaultValue: "",  description: "Will only work if the job has */\${sourceBranch} as GIT branch defined")
        string(name:       'meshVersion',               defaultValue: "",  description: "Optional version of mesh (rest client and image for testing)")
        string(name:       'meshPluginsVersion',        defaultValue: "",  description: "Optional version of mesh plugins (for testing)")
        string(name:       'alohaEditorVersion',        defaultValue: "",  description: "Optional version of aloha editor")
    }

    options {
        withCredentials([usernamePassword(credentialsId: 'docker.gentics.com', usernameVariable: 'repoUsername', passwordVariable: 'repoPassword')])
        timestamps()
        timeout(time: 4, unit: 'HOURS')
        ansiColor('xterm')
    }

    stages {
        stage('Check git commit') {
			when {
				expression {
					return Boolean.valueOf(params.checkGitCommit)
				}
			}

			steps {
				script {
					if ( env.GIT_COMMIT == env.GIT_PREVIOUS_SUCCESSFUL_COMMIT ) {
						echo "env.GIT_COMMIT (" + env.GIT_COMMIT + ") = env.GIT_PREVIOUS_SUCCESSFUL_COMMIT (" + env.GIT_PREVIOUS_SUCCESSFUL_COMMIT + "). Skip building."
						env.BUILD_SKIPPED = "true"
					} else {
						echo "env.GIT_COMMIT (" + env.GIT_COMMIT + ") != env.GIT_PREVIOUS_SUCCESSFUL_COMMIT (" + env.GIT_PREVIOUS_SUCCESSFUL_COMMIT + "). Need to rebuild."
					}
 				}
			}
		}

        stage("Set Version") {
            when {
				expression {
					return env.BUILD_SKIPPED != "true"
				}
			}
            steps {
                script {
                    // Remember the version from the POM, before it is possibly overwritten (e.g. by forceVersion)
                    pomVersion = MavenHelper.getVersion()

                    // Get the version from the parameter
                    version = params.forceVersion

                    // if the version was not set, and this is a release build, get the current maven version
                    if (!version && params.runReleaseBuild) {
                        version = MavenHelper.getVersion()
                    }

                    if (version) {
                        // for a release build, we need to advance a snapshot version to the next release version
                        if (params.runReleaseBuild) {
                            version = MavenHelper.transformSnapshotToReleaseVersion(version)
                        }

                        // in any case, set the version to maven
                        MavenHelper.setVersion(version)
                        currentBuild.description = version
                    }
                }
            }
        }

        // Build the UI in preparation to be used in the CMS
        stage("Build UI") {
            when {
				expression {
					return env.BUILD_SKIPPED != "true"
				}
			}

            environment {
                // Disable colors/special characters, if projects do properly check it
                TERM="dumb"
                // Disable node based color libraries
                FORCE_COLOR="0"
            }

            steps {
                script {
                    dir(path: 'cms-ui') {
                        // Install the dependencies
                        sh "npm ci --no-audit --no-fund"

                        if (version && (version ==~ /[\d]+\.[\d]+\.[\d]+(?:\.[a-zA-Z0-9-]+)?/)) {
                            // Setup the packages to use the correct version for publishing
                            sh "npm run nx -- release version $version"
                        }

                        // Build everything
                        sh "npm run many -- --target=build --configuration=ci --output-style=static"

                        // Pack cms-models, so that it is attached as Maven artifact (classifier "cms-models")
                        // and can be used by snapshot builds of formgen (ee/formgen) and of other projects
                        dir(path: 'dist/libs/cms-models') {
                            if (!params.runReleaseBuild) {
                                def baseVersion = pomVersion?.replaceFirst(/-SNAPSHOT$/, '')
                                if (baseVersion ==~ /\d+\.\d+\.\d+/) {
                                    def timestamp = sh(script: "date -u +%Y%m%d%H%M%S", returnStdout: true).trim()
                                    sh "npm pkg set version=${baseVersion}-SNAPSHOT.${timestamp}"
                                } else {
                                    echo "Not setting a snapshot version for cms-models, POM version ${pomVersion} is not of the form X.Y.Z-SNAPSHOT"
                                }
                            }
                            sh "rm -f ../../cms-models.tgz"
                            def tarball = sh(script: "npm pack --pack-destination ../.. | tail -n 1", returnStdout: true).trim()
                            sh "mv ../../${tarball} ../../cms-models.tgz"
                        }

                        // Run the tests
                        if (params.runTests) {
                            catchError(buildResult: 'UNSTABLE', stageResult: 'UNSTABLE') {
                                sh "npm run many -- --targets=test,component-test --configuration=ci --output-style=static"
                            }
                        }

                        // Create the report-files
                        sh "mkdir target"
                        sh "npm run report:list"
                        sh "npm run report:outdated"
                    }

                    dir(path: 'cms-genaix-ui') {
                        // Install the dependencies of all npm workspaces and build the dist/ of each app,
                        // which the Maven modules in cms-genaix-ui/apps package (workspace-ui, design-studio)
                        sh "npm ci --no-audit --no-fund"
                        sh "npm run build"
                    }
                }
            }

            post {
                always {
                    script {
                        // Ignore missing test results if we only run one test
                        boolean allowEmptyResults = (params.singleTest ? true : false)

                        if (params.runTests) {
                            junit testResults: "cms-ui/.reports/**/VITEST-report.xml", allowEmptyResults: allowEmptyResults
                            junit testResults: "cms-ui/.reports/**/KARMA-report.xml", allowEmptyResults: allowEmptyResults
                            junit testResults: "cms-ui/.reports/**/CYPRESS-component-report.xml", allowEmptyResults: allowEmptyResults
                        }
                    }
                }
            }
        }

        stage("Build, Deploy") {
            when {
				expression {
					return env.BUILD_SKIPPED != "true"
				}
			}

            steps {
                script {
                    def mvnGoal       = "package"
                    def mvnProjects   = ""
                    def mvnArguments  = " -Dnodejs.npm.bin=/opt/node/bin/npm "

                    branchName       = GitHelper.fetchCurrentBranchName()

                    if (params.runTests) {
                        if (!params.runBaseLibTests) {
                            mvnArguments += "-Dsurefire.baselib.excludedGroups=com.gentics.contentnode.tests.category.BaseLibTest"
                        }
                        def skipDBs = ""
                        if (params.skiporacle) {
                            skipDBs += " -Dskip.oracle12.2=true"
                        }
                        if (params.skipmssql) {
                            skipDBs += " -Dskip.mssql08=true"
                        }
                        if (params.skipmysql) {
                            skipDBs += " -Dskip.mysql-stable=true"
                        }
                        if (params.skipmariadb) {
                            skipDBs += " -Dskip.mariadb=true"
                        }

                        mvnArguments += skipDBs
                        if (params.singleTest) {
                            mvnGoal = "test"
                            mvnProjects = " -am -pl 'cms-core,cms-oss-server,cms-cluster/cms-cluster-core,cms-linkchecker/cms-linkchecker-core,cms-search/cms-search-core,cms-translation/cms-translation-core,ee/cms-server,ee/cms-forms/cms-forms-core,ee/cms-multichannelling/cms-multichannelling-core,ee/cms-contentstaging/cms-contentstaging-core'"
                            mvnArguments += "  -DfailIfNoTests=false -Dsurefire.failIfNoSpecifiedTests=false -Dtest=" + params.singleTest
                        }
                    } else {
                        mvnArguments           += " -DskipTests=true -Dskip.unit.tests=true"
                        runJUnitTests = false
                    }

                    // when deploying for the test systems, we do not build the changelog or doc
                    if (params.deployTesting) {
                        mvnProjects = " -am -pl '!cms-oss-changelog,!cms-oss-doc'"
                    }

                    // Update chrome to the latest version
                    //sh "sudo apt-get update"
                    //sh "sudo apt-get install --assume-yes --allow-unauthenticated google-chrome-beta"

                    if (params.runReleaseBuild) {
                        // Release
                        echo "Invoking release build on branch " + branchName + ".."

                        currentBuild.description += ' - Release'

                        if (params.releaseWithNewChangesOnly) {
                            def lastCommitMessage = GitHelper.getLastCommitMessage().trim()

                            if (lastCommitMessage.startsWith(gitCommitTag)) {
                                error "Aborting the release build because there are no new changes. Last commit message is: \"" + lastCommitMessage + "\""
                            }
                        }

                        def codeName = null
                        if (branchName =~ /(release|hotfix)-.*/) {
                            def branchNameSplitters = branchName.split('-')
                            codeName = branchNameSplitters[1]
                        } else {
                            echo 'Warning: The current branch name ' + branchName + ' does not match the patterns hotfix-* or release-*. Pushing to the default Artifactory repository'
                        }

                        mvnGoal = "deploy"
                    } else {
                        // for now, do not build modules in parallel
                        // mvnArguments += " -T 1C"

                        if (params.deploy || params.deployTesting) {
                            // Deploy
                            mvnGoal = "deploy"
                        } else if (params.install) {
                            // Install
                            mvnGoal = "install"
                            mvnProjects = " -am -pl 'cms-oss-bom,cms-core,cms-oss-server,cms-ui,ee/cms-server'"
                            mvnArguments = " -DskipTests=true -Dskip.unit.tests "
                        }
                    }

                    if (mvnGoal == "deploy") {
                        // Fix for NPE when uploading pom to Artifactory that includes <?m2e ?> directives
                        // See: https://www.jfrog.com/jira/browse/RTFACT-17932
                        sh "find . -maxdepth 4 -type f -name 'pom.xml' -print0 | xargs -0 sed -i -r 's/<\\?m2e[[:blank:]]+[[:alnum:]]+[[:blank:]]*\\?>//g'"
                    }

                    // Set custom mesh version (if configured)
                    if (params.meshVersion?.trim() != "") {
                        echo "Setting Mesh version to " + params.meshVersion.trim()
                        MavenHelper.setProperty("mesh.version", params.meshVersion.trim())
                    }

                    // Set custom aloha editor version (if configured)
                    if (params.alohaEditorVersion?.trim() != "") {
                        echo "Setting Aloha Editor version to " + params.alohaEditorVersion.trim()
                        MavenHelper.setProperty("alohaeditor.version", params.alohaEditorVersion.trim())
                    }

                    // Set custom mesh plugins version (if configured)
                    if (params.meshPluginsVersion?.trim() != "") {
                        echo "Setting Mesh Plugins version to " + params.meshPluginsVersion.trim()
                        MavenHelper.setProperty("mesh.forms.plugin.version", params.meshPluginsVersion.trim())
                    }

                    // For snapshot builds, formgen uses @gentics/cms-models packed in the stage "Build UI"
                    if (!params.runReleaseBuild) {
                        mvnArguments += " -Dformgen.cmsModelsSnapshot=true"
                    }

                    // Add credentials for the private npm repository (used by formgen)
                    withCredentials([string(credentialsId: 'nexus-npm', variable: 'NPM_TOKEN')]) {
                        sh "echo //repo.gentics.com/repository/npm-products/:_auth=${env.NPM_TOKEN} >> ~/.npmrc"
                    }

                    // Login to docker.gentics.com so that the tests can pull all Mesh images
                    authDockerRegistry("docker.gentics.com", "docker.gentics.com")
                    authDockerRegistry("docker.gentics.com", "push.docker.gentics.com")
                    // MESH_LICENSEKEY: Mesh license key for the forms publish tests (until Mesh does not require a license any more)
                    withEnv(["TESTCONTAINERS_RYUK_DISABLED=true", "MESH_LICENSEKEY=${mesh_enterprise_licensekey_2}"]) {
                        sh "mvn -B -Dstyle.color=always -U -Dskip.integration.tests " +
                            " -fae -Dmaven.test.failure.ignore=true " + mvnArguments + mvnProjects + " clean " + mvnGoal
                    }

                    if (params.runReleaseBuild) {
                        // Fix for NPE when uploading pom to Artifactory that includes <?m2e ?> directives
                        // See: https://www.jfrog.com/jira/browse/RTFACT-17932
                        // Revert the workaround again for the GIT commit
                        sh "find . -maxdepth 4 -type f -name 'pom.xml' -print0 -exec git checkout {} \\;"
                        MavenHelper.setVersion(version)

                        // Add the modified pom.xml and the generated changelog file
                        def releaseMessage = 'Release of version ' + version
                        GitHelper.addCommit('.', gitCommitTag + ' ' + releaseMessage)

                        if (params.tagRelease) {
                            tagName = version
                            GitHelper.addTag(tagName, releaseMessage)
                        }
                    }
                }
            }

            post {
                always {
                    script {
                        // Ignore missing test results if we only run one test
                        boolean allowEmptyResults = (params.singleTest ? true : false)
                        boolean allowEmptyBaseLibResults = (!params.runBaseLibTests || params.singleTest ? true : false)

                        if (params.runTests) {
                            if (runJUnitTests) {
                                junit testResults: "base-lib/target/surefire-reports/TEST-*.xml", allowEmptyResults: allowEmptyBaseLibResults
                                junit testResults: "cms-core/target/surefire-reports/TEST-*.xml", allowEmptyResults: allowEmptyResults
                                junit testResults: "cms-oss-server/target/surefire-reports/TEST-*.xml", allowEmptyResults: allowEmptyResults
                                junit testResults: "cms-cluster/cms-cluster-core/target/surefire-reports/TEST-*.xml", allowEmptyResults: allowEmptyResults
                                junit testResults: "cms-linkchecker/cms-linkchecker-core/target/surefire-reports/TEST-*.xml", allowEmptyResults: allowEmptyResults
                                junit testResults: "cms-search/cms-search-core/target/surefire-reports/TEST-*.xml", allowEmptyResults: allowEmptyResults
                                junit testResults: "cms-translation/cms-translation-core/target/surefire-reports/TEST-*.xml", allowEmptyResults: allowEmptyResults
                                junit testResults: "ee/cms-server/target/surefire-reports/TEST-*.xml", allowEmptyResults: allowEmptyResults
                                junit testResults: "ee/cms-forms/cms-forms-core/target/surefire-reports/TEST-*.xml", allowEmptyResults: allowEmptyResults
                                junit testResults: "ee/cms-multichannelling/cms-multichannelling-core/target/surefire-reports/TEST-*.xml", allowEmptyResults: allowEmptyResults
                                junit testResults: "ee/cms-contentstaging/cms-contentstaging-core/target/surefire-reports/TEST-*.xml", allowEmptyResults: allowEmptyResults
                            }
                        }
                    }
                }
            }
        }

		stage("Docker build") {
			when {
				expression {
					// Build the docker image only if the parameter runDockerBuild is enabled and
					return env.BUILD_SKIPPED != "true" && params.runDockerBuild
				}
			}

            environment {
                DOCKER_TAG = "${branchName}"
            }

            steps {
                script {
                    if (params.runReleaseBuild) {
                        imageRepo = "docker-products"
                    }
                    authDockerRegistry("docker.gentics.com", "docker.gentics.com")
                    authDockerRegistry("docker.gentics.com", "push.docker.gentics.com")

                    for (dockerImage in dockerImages) {
                        def imageName = "${imageHost}/${imageRepo}/${dockerImage.name}"
                        def imageNameWithTag = "${imageName}:${branchName}"

                        sh "cd ${dockerImage.dir} ; docker build --network=host -t ${imageNameWithTag} ."

                        if (!params.omitScan) {
                            scanImage image: imageNameWithTag, exitCode: 1, dockerParams: "-v ${env.WORKSPACE}/build/trivyignore:/tmp/trivyignore", params: "--ignorefile /tmp/trivyignore"
                        }
                        if (tagName != null) {
                            String dockerImageVersionTag = imageName + ":" + tagName
                            sh "docker tag " + imageNameWithTag + " " + dockerImageVersionTag
                        }
                    }
                }
            }
		}

        stage("Docker Push") {
			when {
				expression {
					// Build the docker image only if the parameter runDockerBuild is enabled and
					return env.BUILD_SKIPPED != "true" && params.runDockerBuild
				}
			}

            environment {
                DOCKER_TAG   = "${branchName}"
            }

            steps {
                script {
                    authDockerRegistry("docker.gentics.com", "docker.gentics.com")
                    authDockerRegistry("docker.gentics.com", "push.docker.gentics.com")

                    for (dockerImage in dockerImages) {
                        def imageName = "${imageHost}/${imageRepo}/${dockerImage.name}"
                        def imageNameWithTag = "${imageName}:${branchName}"

                        // Push released image
                        if (tagName != null) {
                            String dockerImageVersionTag = imageName + ":" + tagName
                            sh "docker push " + dockerImageVersionTag
                        } else if (params.deploy || params.deployTesting) {
                            // push snapshot build image
                            sh "docker push ${imageNameWithTag}"
                        }
                    }
                }
            }
		}

        stage("Build Helm Chart") {
            when {
                expression {
                    return env.BUILD_SKIPPED != "true" && params.runHelmBuild
                }
            }
            steps {
                script {
                    helmVersion = version ?: MavenHelper.getVersion()
                    if (Boolean.valueOf(params.deployTesting)) {
                        //helm version need a semantic version ci-devtest is not valid - prefix test versions with 0-
                        helmVersion = "0-${helmVersion}"
                    }

                    withCredentials([usernamePassword(credentialsId: 'docker.gentics.com', usernameVariable: 'repoUsername', passwordVariable: 'repoPassword')]) {
                       sh 'REPO_USERNAME=$repoUsername REPO_PASSWORD=$repoPassword .jenkins/build-helm-chart.sh ' + helmVersion
                    }

                    if (Boolean.valueOf(params.deploy) || Boolean.valueOf(params.deployTesting)) {
                        if (Boolean.valueOf(params.deployTesting)) {
                            helmRepository = helmRepositoryTest;
                        }

                        withCredentials([usernamePassword(credentialsId: 'docker.gentics.com', usernameVariable: 'repoUsername', passwordVariable: 'repoPassword')]) {
                            def helmPackageFilename = "cms-${helmVersion}.tgz"
                            echo "Deploying CMS Helm Chart"
                            sh "curl -u ${repoUsername}:${repoPassword} ${helmRepository} --upload-file target/${helmPackageFilename}"
                        }
                    }
                }
            }
        }

        stage("UI Integration Tests") {
			when {
				expression {
                    // Needs built docker images to be deployed (as they are used in another job)
                    // And only if the tests should be performed as well
					return env.BUILD_SKIPPED != "true" && params.runDockerBuild && (params.deploy || params.deployTesting) && params.integrationTests
				}
			}

            steps {
                script {
                    def integrationCmsVersion = tagName != null && !tagName.isEmpty() ? tagName : branchName;
                    def testJob = build(job: '/CMP_DEV/CMS/cms-ui-integration-tests/' + branchName,
                        parameters: [
                            string(name: 'variant', value: 'EE'),
                            string(name: 'cmsVersion', value: integrationCmsVersion),
                            // TODO: Get Mesh Version from POM?
                            // string(name: 'meshVersion', value: '2.1.0')
                        ],
                        wait: true
                    )

                    if ( testJob.getBuildVariables()["BUILD_SKIPPED"] == "true" ) {
                        echo "Integration Tests finished with an error"
                    } else {
                        echo "Integration Tests finished successfully"
                    }
                }
            }
		}

		stage("Git push") {
			when {
				expression {
					return env.BUILD_SKIPPED != "true" && params.runReleaseBuild && params.deploy
				}
			}

            steps {
                script {
                    releaseVersion = version
                    version = MavenHelper.getNextSnapShotVersion(version)
                    MavenHelper.setVersion(version)
                    GitHelper.addCommit('.', gitCommitTag + ' Prepare for the next development iteration (' + version + ')')

                    sshagent(["git"]) {
                        GitHelper.pushBranch(branchName)

                        if (tagName != null) {
                            GitHelper.pushTag(tagName)
                        }
                    }
                }
            }
        }

        stage("Publish NPM Packages") {
            when {
                expression {
                    return params.runReleaseBuild && params.deploy
                }
            }

            environment {
                // Disable colors/special characters, if projects do properly check it
                TERM="dumb"
                // Disable node based color libraries
                FORCE_COLOR="0"
            }

            steps {
                script {
                    dir(path: 'cms-ui') {
                        // Add private repository credentials and scopes
                        withCredentials([string(credentialsId: 'nexus-npm', variable: 'NPM_TOKEN')]) {
                            sh "echo //repo.gentics.com/repository/npm-products/:_auth=${env.NPM_TOKEN} >> ~/.npmrc"
                        }

                        // Publish the packages to npm repository
                        sh "npm run nx -- release publish --output-style=static"
                    }
                }
            }
        }
    }
}
