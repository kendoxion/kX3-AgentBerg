package com.kendoxion.kx3ag.data.settings

data class SearchPreset(val name: String, val template: CustomSearch) {
    fun applyTo(current: CustomSearch): CustomSearch = template.copy(apiKey = current.apiKey)
}

object SearchPresets {
    val PERPLEXITY = SearchPreset(
        name = "Perplexity Sonar",
        template = CustomSearch(
            url = "https://api.perplexity.ai/chat/completions",
            method = SearchMethod.POST,
            headers = listOf(HeaderEntry("Authorization", "Bearer ${CustomSearch.KEY_PLACEHOLDER}")),
            body = """{"model": "sonar", "messages": [{"role": "user", "content": "${CustomSearch.QUERY_PLACEHOLDER}"}]}""",
            resultsPath = "search_results",
            titleField = "title",
            linkField = "url",
            snippetFields = "snippet,date",
        ),
    )

    val TAVILY = SearchPreset(
        name = "Tavily",
        template = CustomSearch(
            url = "https://api.tavily.com/search",
            method = SearchMethod.POST,
            headers = listOf(HeaderEntry("Authorization", "Bearer ${CustomSearch.KEY_PLACEHOLDER}")),
            body = """{"query": "${CustomSearch.QUERY_PLACEHOLDER}", "max_results": ${CustomSearch.COUNT_PLACEHOLDER}, "search_depth": "basic"}""",
            resultsPath = "results",
            titleField = "title",
            linkField = "url",
            snippetFields = "content",
        ),
    )

    val BRAVE = SearchPreset(
        name = "Brave Search",
        template = CustomSearch(
            url = "https://api.search.brave.com/res/v1/web/search?q=${CustomSearch.QUERY_PLACEHOLDER}&count=${CustomSearch.COUNT_PLACEHOLDER}",
            method = SearchMethod.GET,
            headers = listOf(
                HeaderEntry("Accept", "application/json"),
                HeaderEntry("X-Subscription-Token", CustomSearch.KEY_PLACEHOLDER),
            ),
            body = "",
            resultsPath = "web.results",
            titleField = "title",
            linkField = "url",
            snippetFields = "description",
        ),
    )

    val SERPER = SearchPreset(
        name = "Serper (Google)",
        template = CustomSearch(
            url = "https://google.serper.dev/search",
            method = SearchMethod.POST,
            headers = listOf(HeaderEntry("X-API-KEY", CustomSearch.KEY_PLACEHOLDER)),
            body = """{"q": "${CustomSearch.QUERY_PLACEHOLDER}", "num": ${CustomSearch.COUNT_PLACEHOLDER}}""",
            resultsPath = "organic",
            titleField = "title",
            linkField = "link",
            snippetFields = "snippet",
        ),
    )

    val FIRECRAWL = SearchPreset(
        name = "Firecrawl",
        template = CustomSearch(
            url = "https://api.firecrawl.dev/v1/search",
            method = SearchMethod.POST,
            headers = listOf(HeaderEntry("Authorization", "Bearer ${CustomSearch.KEY_PLACEHOLDER}")),
            body = """{"query": "${CustomSearch.QUERY_PLACEHOLDER}", "limit": ${CustomSearch.COUNT_PLACEHOLDER}}""",
            resultsPath = "data",
            titleField = "title",
            linkField = "url",
            snippetFields = "description,markdown",
        ),
    )

    val EXA = SearchPreset(
        name = "Exa",
        template = CustomSearch(
            url = "https://api.exa.ai/search",
            method = SearchMethod.POST,
            headers = listOf(HeaderEntry("x-api-key", CustomSearch.KEY_PLACEHOLDER)),
            body = """{"query": "${CustomSearch.QUERY_PLACEHOLDER}", "numResults": ${CustomSearch.COUNT_PLACEHOLDER}, "type": "auto", "contents": {"highlights": true}}""",
            snippetFields = "highlights,text",
        ),
    )

    val all = listOf(PERPLEXITY, TAVILY, BRAVE, SERPER, FIRECRAWL, EXA)
}
