import org.gradle.api.file.ConfigurableFileCollection
import org.gradle.api.file.DirectoryProperty
import org.gradle.api.tasks.InputFiles
import org.gradle.api.tasks.Internal
import org.gradle.api.tasks.OutputDirectory
import org.gradle.api.tasks.PathSensitive
import org.gradle.api.tasks.PathSensitivity
import org.gradle.api.tasks.TaskAction

plugins {
    id("com.android.application")
}

/**
 * Copies the playable web build at the repository root (index.html, css/, js/)
 * into the generated APK assets. The web build is the single source of truth, so
 * every Android build ships exactly the game that is verified in the browser.
 */
abstract class SyncWebAssetsTask : DefaultTask() {
    @get:Internal
    abstract val repoRoot: DirectoryProperty

    @get:InputFiles
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val webInputs: ConfigurableFileCollection

    @get:OutputDirectory
    abstract val outputDir: DirectoryProperty

    @TaskAction
    fun sync() {
        val src = repoRoot.get().asFile
        val outRoot = outputDir.get().asFile
        val www = outRoot.resolve("www")
        www.deleteRecursively()
        www.mkdirs()
        src.resolve("index.html").copyTo(www.resolve("index.html"), overwrite = true)
        for (name in listOf("css", "js")) {
            val from = src.resolve(name)
            val to = www.resolve(name)
            from.walkTopDown().filter { it.isFile }.forEach { file ->
                val dest = File(to, file.relativeTo(from).path)
                dest.parentFile.mkdirs()
                file.copyTo(dest, overwrite = true)
            }
        }
    }
}

val webRoot = rootProject.projectDir.parentFile

val syncWebAssets = tasks.register<SyncWebAssetsTask>("syncWebAssets") {
    repoRoot.set(webRoot)
    webInputs.from(webRoot.resolve("index.html"), webRoot.resolve("css"), webRoot.resolve("js"))
    outputDir.set(layout.buildDirectory.dir("generated/webAssets"))
}

androidComponents {
    onVariants(selector().all()) { variant ->
        variant.sources.assets?.addGeneratedSourceDirectory(syncWebAssets, SyncWebAssetsTask::outputDir)
    }
}

android {
    namespace = "com.afterglow.vicecity"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.afterglow.vicecity"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
    }

    signingConfigs {
        create("release") {
            storeFile = rootProject.file("keystore/afterglow-release.jks")
            storePassword = "afterglow2026"
            keyAlias = "afterglow"
            keyPassword = "afterglow2026"
        }
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
        release {
            isMinifyEnabled = false
            isShrinkResources = false
            signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("androidx.core:core:1.15.0")
    implementation("androidx.webkit:webkit:1.12.1")
}
