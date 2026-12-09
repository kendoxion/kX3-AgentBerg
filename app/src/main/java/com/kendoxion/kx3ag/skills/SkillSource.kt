package com.kendoxion.kx3ag.skills

sealed interface SkillSource {
    data class GitHubRepo(val owner: String, val repo: String, val ref: String?, val path: String?) : SkillSource {
        val zipUrl: String
            get() = "https://api.github.com/repos/$owner/$repo/zipball" + (ref?.let { "/$it" } ?: "")

        val candidateZipUrls: List<String>
            get() = if (ref != null) {
                listOf(
                    "https://codeload.github.com/$owner/$repo/zip/$ref",
                    "https://codeload.github.com/$owner/$repo/zip/refs/heads/$ref",
                    "https://codeload.github.com/$owner/$repo/zip/refs/tags/$ref",
                    zipUrl,
                )
            } else {
                listOf(
                    zipUrl,
                    "https://codeload.github.com/$owner/$repo/zip/refs/heads/main",
                    "https://codeload.github.com/$owner/$repo/zip/refs/heads/master",
                )
            }
    }

    data class SingleFile(val url: String) : SkillSource

    data class Archive(val url: String) : SkillSource

    companion object {
        private const val HTTPS = "https://"
        private const val HTTP = "http://"
        private const val GITHUB_HOST = "github.com"
        private const val WWW_GITHUB_HOST = "www.github.com"
        private const val RAW_HOST = "raw.githubusercontent.com"
        private const val CODELOAD_HOST = "codeload.github.com"
        private const val TREE = "tree"
        private const val BLOB = "blob"
        private const val ARCHIVE = "archive"
        private const val RELEASES = "releases"
        private const val GIT_SUFFIX = ".git"
        private const val OWNER_AND_REPO_INDEX = 2
        private const val REF_INDEX = 3
        private const val PATH_INDEX = 4
        private val SHORTHAND = Regex("^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+(/.*)?$")

        fun parse(link: String): SkillSource? {
            val raw = link.trim()
            if (raw.isEmpty()) return null
            val normalized = when {
                raw.startsWith(HTTPS, ignoreCase = true) -> HTTPS + raw.substring(HTTPS.length)
                raw.startsWith(HTTP, ignoreCase = true) -> HTTPS + raw.substring(HTTP.length)
                raw.startsWith("github.com/", ignoreCase = true) || raw.startsWith("www.github.com/", ignoreCase = true) -> "$HTTPS$raw"
                SHORTHAND.matches(raw) -> {
                    val parts = raw.split('/').filter(String::isNotEmpty)
                    val subPath = parts.drop(OWNER_AND_REPO_INDEX).takeIf { it.isNotEmpty() }?.joinToString("/")
                    return repository(parts).copy(path = subPath)
                }
                else -> return null
            }

            val withoutScheme = normalized.removePrefix(HTTPS).substringBefore('?').substringBefore('#').trimEnd('/')
            val host = withoutScheme.substringBefore('/').lowercase()
            val segments = withoutScheme.substringAfter('/', "").split('/').filter(String::isNotEmpty)
            return when {
                host == CODELOAD_HOST -> Archive("$HTTPS$withoutScheme")
                host == GITHUB_HOST || host == WWW_GITHUB_HOST -> fromGitHub(segments, "$HTTPS$withoutScheme")
                host == RAW_HOST -> SingleFile("$HTTPS$withoutScheme")
                withoutScheme.endsWith(".zip", ignoreCase = true) -> Archive("$HTTPS$withoutScheme")
                else -> SingleFile("$HTTPS$withoutScheme")
            }
        }

        private fun fromGitHub(segments: List<String>, fullUrl: String): SkillSource? {
            if (segments.size < OWNER_AND_REPO_INDEX) return null
            val kind = segments.getOrNull(OWNER_AND_REPO_INDEX)
            val ref = segments.getOrNull(REF_INDEX)
            val path = segments.drop(PATH_INDEX).takeIf { it.isNotEmpty() }?.joinToString("/")
            return when {
                (kind == ARCHIVE || kind == RELEASES) && fullUrl.endsWith(".zip", ignoreCase = true) -> Archive(fullUrl)
                kind == BLOB && ref != null && path != null ->
                    SingleFile("$HTTPS$RAW_HOST/${segments[0]}/${segments[1]}/$ref/$path")
                kind == TREE && ref != null -> repository(segments).copy(ref = ref, path = path)
                else -> repository(segments)
            }
        }

        private fun repository(parts: List<String>) =
            GitHubRepo(parts[0], parts[1].removeSuffix(GIT_SUFFIX), ref = null, path = null)
    }
}
