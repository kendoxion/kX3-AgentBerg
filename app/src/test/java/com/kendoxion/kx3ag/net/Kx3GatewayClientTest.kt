package com.kendoxion.kx3ag.net

import com.kendoxion.kx3ag.data.settings.ApiFormat
import com.kendoxion.kx3ag.data.settings.CloudBackendSettings
import com.kendoxion.kx3ag.data.settings.NetworkSettings
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Before
import org.junit.Test

class Kx3GatewayClientTest {
    private val server = MockWebServer()
    private lateinit var client: Kx3GatewayClient

    @Before
    fun setUp() {
        server.start()
        client = Kx3GatewayClient(HttpClientProvider(flowOf(NetworkSettings()), TestScope()))
    }

    @After
    fun tearDown() {
        server.close()
    }

    @Test
    fun `exchanges personal access key for JWT session and builds managed provider`() = runTest {
        server.enqueue(
            MockResponse.Builder()
                .code(200)
                .body("""{"access_token":"jwt.access.1","refresh_token":"jwt.refresh.1","expires_in":86400,"user":{"id":"u1","label":"owner","rpm_limit":60,"daily_token_quota":500000}}""")
                .build(),
        )
        val baseUrl = server.url("/").toString().trimEnd('/')
        val session = client.exchangeAccessKey(baseUrl, "kx3_secret")

        assertEquals("jwt.access.1", session.accessToken)
        assertEquals("owner", session.user.label)
        assertEquals(500_000L, session.user.dailyTokenQuota)

        val provider = Kx3GatewayClient.managedProvider(baseUrl, session.accessToken)
        assertEquals(CloudBackendSettings.MANAGED_PROVIDER_ID, provider.id)
        assertEquals(ApiFormat.OPENAI, provider.format)
        assertEquals("$baseUrl/v1", provider.baseUrl)
        assertEquals("jwt.access.1", provider.apiKey)
    }

    @Test
    fun `uploads and downloads encrypted sync snapshot`() = runTest {
        server.enqueue(MockResponse.Builder().code(200).body("""{"ok":true,"version":2,"updated_at":1700000000000}""").build())
        server.enqueue(
            MockResponse.Builder()
                .code(200)
                .body("""{"snapshot":{"ciphertext":"enc-blob","checksum":"abc123","version":2,"updated_at":1700000000000}}""")
                .build(),
        )
        val baseUrl = server.url("/").toString().trimEnd('/')

        val updatedAt = client.uploadSyncSnapshot(baseUrl, "tok", CloudSyncSnapshot("enc-blob", "abc123", 2))
        assertEquals(1_700_000_000_000L, updatedAt)

        val loaded = client.downloadSyncSnapshot(baseUrl, "tok")
        assertNotNull(loaded)
        assertEquals("enc-blob", loaded?.ciphertext)
        assertEquals("abc123", loaded?.checksum)
    }
}
