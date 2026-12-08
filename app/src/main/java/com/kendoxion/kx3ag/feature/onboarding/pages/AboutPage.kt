package com.kendoxion.kx3ag.feature.onboarding.pages

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.feature.onboarding.PageScaffold
import com.kendoxion.kx3ag.feature.onboarding.reveal
import com.kendoxion.kx3ag.feature.onboarding.sims.AskScene

@Composable
fun AboutPage() {
    PageScaffold(
        title = stringResource(R.string.onboarding_about_title),
        body = stringResource(R.string.onboarding_about_body),
    ) {
        AskScene(Modifier.reveal(2))
    }
}
