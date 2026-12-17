package com.kendoxion.kx3ag.feature.multitool

import android.annotation.SuppressLint
import android.webkit.ConsoleMessage
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.ToggleButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Arrow_back
import com.composables.icons.materialsymbols.rounded.Arrow_forward
import com.composables.icons.materialsymbols.rounded.Content_copy
import com.composables.icons.materialsymbols.rounded.Delete
import com.composables.icons.materialsymbols.rounded.Play_arrow
import com.composables.icons.materialsymbols.rounded.Refresh
import com.composables.icons.materialsymbols.rounded.Web_asset
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.artifacts.ArtifactStore
import com.kendoxion.kx3ag.artifacts.WebArtifact
import com.kendoxion.kx3ag.ui.components.SettingsScaffold
import com.kendoxion.kx3ag.ui.components.copyText
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont
import kotlinx.coroutines.launch

private enum class WebTab { ARTIFACTS, BROWSER }

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun WebSandboxScreen(onBack: () -> Unit) {
    val context = LocalContext.current
    val container = (context.applicationContext as App).container
    val clipboard = LocalClipboard.current
    val scope = rememberCoroutineScope()

    val artifacts by container.artifacts.artifacts.collectAsStateWithLifecycle()
    val stagedUrl by container.artifacts.activeBrowserUrl.collectAsStateWithLifecycle()

    var selectedTab by rememberSaveable { mutableStateOf(if (artifacts.isNotEmpty()) WebTab.ARTIFACTS else WebTab.BROWSER) }
    var activeArtifact by remember { mutableStateOf<WebArtifact?>(null) }
    val consoleLogs = remember { mutableStateListOf<String>() }

    var urlInput by rememberSaveable(stagedUrl) { mutableStateOf(stagedUrl) }
    var currentBrowserUrl by rememberSaveable(stagedUrl) { mutableStateOf(stagedUrl) }
    var browserWebView by remember { mutableStateOf<WebView?>(null) }

    SettingsScaffold(
        title = activeArtifact?.title ?: stringResource(R.string.mt_web_sandbox_title),
        onBack = {
            if (activeArtifact != null) activeArtifact = null else onBack()
        },
        actions = {
            activeArtifact?.let { art ->
                IconButton(onClick = {
                    scope.launch {
                        clipboard.copyText(art.html)
                        Toast.makeText(context, R.string.mt_copied_toast, Toast.LENGTH_SHORT).show()
                    }
                }) {
                    Icon(MaterialSymbols.Rounded.Content_copy, contentDescription = null)
                }
            }
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(top = padding.calculateTopPadding())
                .navigationBarsPadding(),
        ) {
            val preview = activeArtifact
            if (preview != null) {
                AndroidView(
                    factory = { ctx ->
                        WebView(ctx).apply {
                            settings.javaScriptEnabled = true
                            settings.domStorageEnabled = true
                            settings.allowFileAccess = false
                            settings.allowContentAccess = false
                            webViewClient = WebViewClient()
                            webChromeClient = object : WebChromeClient() {
                                override fun onConsoleMessage(msg: ConsoleMessage): Boolean {
                                    consoleLogs.add("[${msg.messageLevel().name}] ${msg.message()}")
                                    if (consoleLogs.size > 40) consoleLogs.removeAt(0)
                                    return true
                                }
                            }
                            loadDataWithBaseURL(
                                "https://kx3-sandbox.local/",
                                ArtifactStore.wrapForSandbox(preview.html, preview.title, dark = true),
                                "text/html",
                                "UTF-8",
                                null,
                            )
                        }
                    },
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                )
                if (consoleLogs.isNotEmpty()) {
                    Surface(
                        color = MaterialTheme.colorScheme.surfaceContainerLowest,
                        modifier = Modifier.fillMaxWidth().padding(8.dp),
                        shape = RoundedCornerShape(12.dp),
                    ) {
                        Text(
                            consoleLogs.takeLast(5).joinToString("\n"),
                            style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(10.dp),
                        )
                    }
                }
                return@Column
            }

            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween),
            ) {
                val tabs = listOf(
                    WebTab.ARTIFACTS to "${stringResource(R.string.mt_web_tab_artifacts)} (${artifacts.size})",
                    WebTab.BROWSER to stringResource(R.string.mt_web_tab_browser),
                )
                tabs.forEachIndexed { idx, (tab, label) ->
                    val checked = selectedTab == tab
                    ToggleButton(
                        checked = checked,
                        onCheckedChange = { if (!checked) selectedTab = tab },
                        modifier = Modifier.weight(1f),
                        shapes = if (idx == 0) ButtonGroupDefaults.connectedLeadingButtonShapes()
                        else ButtonGroupDefaults.connectedTrailingButtonShapes(),
                        contentPadding = PaddingValues(horizontal = 6.dp, vertical = 8.dp),
                    ) {
                        Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.labelLarge)
                    }
                }
            }

            if (selectedTab == WebTab.ARTIFACTS) {
                if (artifacts.isEmpty()) {
                    BoxEmptyArtifacts(modifier = Modifier.fillMaxSize().padding(20.dp))
                } else {
                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        items(artifacts, key = { it.id }) { art ->
                            Kx3GlassSurface(onClick = { consoleLogs.clear(); activeArtifact = art }, shape = RoundedCornerShape(18.dp)) {
                                Row(
                                    Modifier.fillMaxWidth().padding(14.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                ) {
                                    Icon(MaterialSymbols.Rounded.Web_asset, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                                    Column(Modifier.weight(1f)) {
                                        Text(art.title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        Text(
                                            "${art.kind.uppercase()} • ${art.html.length} chars",
                                            style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                    IconButton(onClick = { consoleLogs.clear(); activeArtifact = art }) {
                                        Icon(MaterialSymbols.Rounded.Play_arrow, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                                    }
                                    IconButton(onClick = { container.artifacts.delete(art.id) }) {
                                        Icon(MaterialSymbols.Rounded.Delete, contentDescription = null, tint = MaterialTheme.colorScheme.error)
                                    }
                                }
                            }
                        }
                    }
                }
            } else {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    IconButton(onClick = { browserWebView?.takeIf { it.canGoBack() }?.goBack() }, modifier = Modifier.size(34.dp)) {
                        Icon(MaterialSymbols.Rounded.Arrow_back, contentDescription = null, modifier = Modifier.size(18.dp))
                    }
                    IconButton(onClick = { browserWebView?.takeIf { it.canGoForward() }?.goForward() }, modifier = Modifier.size(34.dp)) {
                        Icon(MaterialSymbols.Rounded.Arrow_forward, contentDescription = null, modifier = Modifier.size(18.dp))
                    }
                    OutlinedTextField(
                        value = urlInput,
                        onValueChange = { urlInput = it },
                        singleLine = true,
                        textStyle = MaterialTheme.typography.bodySmall.copy(fontFamily = TacticalMonoFont),
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Go),
                        keyboardActions = KeyboardActions(onGo = {
                            val normalized = if (urlInput.startsWith("http://") || urlInput.startsWith("https://")) urlInput else "https://$urlInput"
                            currentBrowserUrl = normalized
                            browserWebView?.loadUrl(normalized)
                        }),
                        modifier = Modifier.weight(1f),
                    )
                    IconButton(onClick = { browserWebView?.reload() }, modifier = Modifier.size(34.dp)) {
                        Icon(MaterialSymbols.Rounded.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
                    }
                }
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 2.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    listOf("http://127.0.0.1:3000", "http://127.0.0.1:8080", "https://huggingface.co/models?library=gguf").forEach { quick ->
                        FilledTonalButton(
                            onClick = {
                                urlInput = quick
                                currentBrowserUrl = quick
                                browserWebView?.loadUrl(quick)
                            },
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp),
                            modifier = Modifier.height(30.dp),
                        ) {
                            Text(quick.removePrefix("https://").removePrefix("http://").take(18), style = MaterialTheme.typography.labelSmall)
                        }
                    }
                }
                Spacer(Modifier.height(4.dp))
                AndroidView(
                    factory = { ctx ->
                        WebView(ctx).apply {
                            settings.javaScriptEnabled = true
                            settings.domStorageEnabled = true
                            settings.loadWithOverviewMode = true
                            settings.useWideViewPort = true
                            webViewClient = object : WebViewClient() {
                                override fun onPageFinished(view: WebView?, url: String?) {
                                    if (!url.isNullOrBlank()) urlInput = url
                                }
                            }
                            loadUrl(currentBrowserUrl)
                            browserWebView = this
                        }
                    },
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                )
            }
        }
    }
}

@Composable
private fun BoxEmptyArtifacts(modifier: Modifier = Modifier) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Kx3GlassSurface(shape = RoundedCornerShape(20.dp)) {
            Column(Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(stringResource(R.string.mt_artifacts_empty_title), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                Text(stringResource(R.string.mt_artifacts_empty_body), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}
