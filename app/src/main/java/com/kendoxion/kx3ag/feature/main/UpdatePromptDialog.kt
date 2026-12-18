package com.kendoxion.kx3ag.feature.main

import android.content.Intent
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.updates.ApkInstaller
import com.kendoxion.kx3ag.data.updates.UpdateStatus
import kotlinx.coroutines.launch

@Composable
fun UpdatePromptDialog(offer: UpdateStatus.Available, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var progress by remember { mutableStateOf<Float?>(null) }
    val open = { url: String -> context.startActivity(Intent(Intent.ACTION_VIEW, url.toUri())) }
    val install: () -> Unit = {
        val apk = offer.apkUrl
        if (apk == null) {
            open(offer.pageUrl)
            onDismiss()
        } else {
            progress = 0f
            scope.launch {
                val http = (context.applicationContext as App).container.httpClients
                val result = ApkInstaller.downloadAndInstall(context, http, apk) { progress = it }
                if (result is ApkInstaller.Result.Failed) open(apk)
                onDismiss()
            }
        }
    }
    AlertDialog(
        onDismissRequest = { if (progress == null) onDismiss() },
        title = { Text(stringResource(R.string.update_prompt_title)) },
        text = {
            Column {
                Text(stringResource(R.string.update_prompt_body, offer.version))
                progress?.let { LinearProgressIndicator(progress = { it }, modifier = Modifier.padding(top = 12.dp)) }
                TextButton(onClick = { open(offer.pageUrl) }) { Text(stringResource(R.string.update_prompt_changelog)) }
            }
        },
        confirmButton = {
            TextButton(onClick = install, enabled = progress == null) { Text(stringResource(R.string.update_prompt_install)) }
        },
        dismissButton = { TextButton(onClick = onDismiss, enabled = progress == null) { Text(stringResource(R.string.update_prompt_later)) } },
    )
}
