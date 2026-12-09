# Helper script: copies your permanent InvokerKX3 release signing secrets from
# keystore/github-secrets.local.txt into your clipboard one by one and opens
# the GitHub Actions Secrets page so every GitHub Release uses the SAME permanent
# APK certificate (eliminating "Package conflicts with existing package" forever!).
$ErrorActionPreference = "Stop"

$secretsFile = Join-Path $PSScriptRoot "..\keystore\github-secrets.local.txt"
if (-not (Test-Path $secretsFile)) {
    Write-Error "Missing $secretsFile. Run scripts/generate-keystore.ps1 first."
    exit 1
}

$url = "https://github.com/kendoxion/kX3-AgentBerg/settings/secrets/actions"
Write-Host ""
Write-Host "=== InvokerKX3 Permanent GitHub Release Signing Setup ===" -ForegroundColor Yellow
Write-Host "Opening: $url" -ForegroundColor Cyan
Start-Process $url

$lines = Get-Content $secretsFile
$pairs = [ordered]@{}
foreach ($line in $lines) {
    if ($line -match '^(KEYSTORE_BASE64|KEYSTORE_PASSWORD|KEY_ALIAS|KEY_PASSWORD)=(.+)$') {
        $pairs[$matches[1]] = $matches[2].Trim()
    }
}

foreach ($name in @("KEYSTORE_BASE64", "KEYSTORE_PASSWORD", "KEY_ALIAS", "KEY_PASSWORD")) {
    if (-not $pairs.Contains($name)) {
        Write-Warning "Key $name not found in $secretsFile"
        continue
    }
    Set-Clipboard -Value $pairs[$name]
    Write-Host ""
    Write-Host "-> Copied secret value for [$name] to clipboard (length: $($pairs[$name].Length) chars)." -ForegroundColor Green
    Write-Host "   In GitHub -> 'New repository secret', enter Name: $name and press Ctrl+V into Secret." -ForegroundColor Gray
    Read-Host "   Press ENTER after saving [$name] to copy the next secret"
}

Write-Host ""
Write-Host "Done! Re-run the latest GitHub Actions release workflow (or push next tag) so all GitHub Releases share the permanent certificate." -ForegroundColor Green
