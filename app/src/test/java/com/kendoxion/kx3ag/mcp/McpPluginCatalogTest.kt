package com.kendoxion.kx3ag.mcp

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class McpPluginCatalogTest {

    @Test
    fun `catalog contains plugins across all non-all categories`() {
        val categories = McpPluginCatalog.entries.map { it.category }.toSet()
        assertTrue(McpPluginCategory.DEV in categories)
        assertTrue(McpPluginCategory.SEARCH in categories)
        assertTrue(McpPluginCategory.DOCS in categories)
        assertTrue(McpPluginCategory.PRODUCTIVITY in categories)
        assertTrue(McpPluginCategory.CLOUD in categories)
    }

    @Test
    fun `free only filter returns only no-auth plugins`() {
        val free = McpPluginCatalog.filter(query = "", category = McpPluginCategory.ALL, freeOnly = true)
        assertTrue(free.isNotEmpty())
        assertTrue(free.all { it.auth == McpAuthKind.FREE_NO_AUTH })
    }

    @Test
    fun `query and category filters narrow results accurately`() {
        val results = McpPluginCatalog.filter(query = "cloudflare", category = McpPluginCategory.CLOUD)
        assertTrue(results.isNotEmpty())
        assertTrue(results.all { it.category == McpPluginCategory.CLOUD })
        assertFalse(results.any { it.id == "notion" })
    }
}
