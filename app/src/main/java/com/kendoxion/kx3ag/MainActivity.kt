package com.kendoxion.kx3ag

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.lifecycleScope
import com.kendoxion.kx3ag.data.settings.CloudBackendSettings
import com.kendoxion.kx3ag.data.settings.EngineMode
import com.kendoxion.kx3ag.feature.main.IncomingShare
import com.kendoxion.kx3ag.net.SetupDeepLink
import com.kendoxion.kx3ag.net.SetupDeepLinkApplier
import com.kendoxion.kx3ag.net.SetupDeepLinkPayload
import com.kendoxion.kx3ag.net.SetupLinkResult
import com.kendoxion.kx3ag.ui.avatar.ProvideAgentLook
import com.kendoxion.kx3ag.ui.components.SetupDeepLinkConfirmDialog
import com.kendoxion.kx3ag.ui.components.stringRes
import com.kendoxion.kx3ag.ui.haptics.ProvideHaptics
import com.kendoxion.kx3ag.ui.keyboard.KeyboardGuard
import com.kendoxion.kx3ag.ui.locale.AppLocale
import com.kendoxion.kx3ag.ui.navigation.AppNavHost
import com.kendoxion.kx3ag.ui.navigation.LaunchTarget
import com.kendoxion.kx3ag.ui.theme.AssistantTheme
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import java.io.IOException
import java.net.URI

private data class PendingSetupConfirmation(
    val payload: SetupDeepLinkPayload,
    val existingDomain: String?,
    val targetMode: EngineMode,
)

class MainActivity : ComponentActivity() {
    private val pendingChatId = MutableStateFlow<String?>(null)
    private val pendingTarget = MutableStateFlow<LaunchTarget?>(null)
    private val pendingSetup = MutableStateFlow<PendingSetupConfirmation?>(null)

    override fun attachBaseContext(newBase: Context) {
        super.attachBaseContext(AppLocale.wrap(newBase))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT),
        )
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) consume(intent)
        setContent {
            val chatToOpen by pendingChatId.collectAsStateWithLifecycle()
            val target by pendingTarget.collectAsStateWithLifecycle()
            val setupPrompt by pendingSetup.collectAsStateWithLifecycle()
            var applyingSetup by remember { mutableStateOf(false) }
            val scope = rememberCoroutineScope()
            AssistantTheme {
                ProvideAgentLook {
                    ProvideHaptics {
                        KeyboardGuard()
                        AppNavHost(
                            chatToOpen = chatToOpen,
                            onChatOpened = { pendingChatId.value = null },
                            target = target,
                            onTargetHandled = { pendingTarget.value = null },
                        )
                        setupPrompt?.let { confirmation ->
                            SetupDeepLinkConfirmDialog(
                                payload = confirmation.payload,
                                existingConnectedDomain = confirmation.existingDomain,
                                targetMode = confirmation.targetMode,
                                applying = applyingSetup,
                                onConfirm = {
                                    if (applyingSetup) return@SetupDeepLinkConfirmDialog
                                    applyingSetup = true
                                    scope.launch {
                                        val container = (application as App).container
                                        runCatching {
                                            SetupDeepLinkApplier.apply(
                                                payload = confirmation.payload,
                                                settings = container.settings,
                                                gateway = container.gateway,
                                            )
                                        }.onSuccess { outcome ->
                                            pendingSetup.value = null
                                            val modeLabel = getString(
                                                if (outcome.mode == EngineMode.HYBRID) R.string.engine_mode_hybrid_short
                                                else R.string.engine_mode_god_short,
                                            )
                                            val msg = if (outcome.pingOk && outcome.latencyMs != null) {
                                                getString(R.string.setup_link_applied_ping_ok, modeLabel, outcome.latencyMs)
                                            } else {
                                                getString(R.string.setup_link_applied_ping_warn, modeLabel)
                                            }
                                            Toast.makeText(this@MainActivity, msg, Toast.LENGTH_LONG).show()
                                        }.onFailure { err ->
                                            Toast.makeText(
                                                this@MainActivity,
                                                err.message ?: getString(R.string.cloud_backend_failed_toast),
                                                Toast.LENGTH_LONG,
                                            ).show()
                                        }
                                        applyingSetup = false
                                    }
                                },
                                onDismiss = { pendingSetup.value = null },
                            )
                        }
                    }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        consume(intent)
    }

    private fun consume(intent: Intent?) {
        intent?.getStringExtra(EXTRA_CHAT_ID)?.let { pendingChatId.value = it }
        LaunchTarget.parse(intent?.getStringExtra(EXTRA_TARGET))?.let { pendingTarget.value = it }
        val container = (application as App).container
        val dataUri = intent?.data
        if (dataUri != null && SetupDeepLink.looksLikeSetupLink(dataUri.toString())) {
            handleSetupDeepLink(dataUri.toString())
            return
        }
        dataUri?.takeIf(container.mcpSignIn::isCallback)?.let { callback ->
            container.applicationScope.launch { container.mcpSignIn.complete(callback) }
        }
        IncomingShare.from(intent)?.let(::openShareInNewChat)
    }

    private fun handleSetupDeepLink(rawUri: String) {
        when (val result = SetupDeepLink.parse(rawUri, allowDebugHttp = BuildConfig.DEBUG)) {
            is SetupLinkResult.Invalid -> {
                Toast.makeText(this, result.error.stringRes(), Toast.LENGTH_LONG).show()
            }
            is SetupLinkResult.Valid -> {
                val container = (application as App).container
                lifecycleScope.launch {
                    val current = container.settings.current()
                    val existingDomain = current.cloud.takeIf { it.isConnected }?.normalizedBaseUrl?.let { url ->
                        runCatching { URI(url).host }.getOrNull() ?: url
                    }
                    val hasLocalKeys = current.providers.any {
                        it.id != CloudBackendSettings.MANAGED_PROVIDER_ID && it.apiKey.isNotBlank()
                    }
                    pendingSetup.value = PendingSetupConfirmation(
                        payload = result.payload,
                        existingDomain = existingDomain,
                        targetMode = if (hasLocalKeys) EngineMode.HYBRID else EngineMode.GOD_MODE,
                    )
                }
            }
        }
    }

    private fun openShareInNewChat(share: IncomingShare) {
        val container = (application as App).container
        lifecycleScope.launch {
            val imported = share.files.mapNotNull { uri ->
                try {
                    container.attachments.import(uri)
                } catch (e: IOException) {
                    null
                } catch (e: SecurityException) {
                    null
                }
            }
            if (imported.size < share.files.size) Toast.makeText(this@MainActivity, R.string.share_some_files_failed, Toast.LENGTH_SHORT).show()
            val draft = container.chats.draft(null)
            container.chats.saveDraft(null, IncomingShare.merged(draft.text, share.text), draft.attachments + imported)
            pendingTarget.value = LaunchTarget.NEW_CHAT
        }
    }

    companion object {
        const val EXTRA_CHAT_ID = "com.kendoxion.kx3ag.extra.CHAT_ID"
        const val EXTRA_TARGET = "com.kendoxion.kx3ag.extra.TARGET"

        fun targetIntent(context: Context, target: LaunchTarget): Intent =
            Intent(context, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                .putExtra(EXTRA_TARGET, target.name)

        fun chatIntent(context: Context, chatId: String?): Intent =
            Intent(context, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                .apply { chatId?.let { putExtra(EXTRA_CHAT_ID, it) } }
    }
}
