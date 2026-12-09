<#
.SYNOPSIS
  1-Click Cloudflare Workers Auto-Deploy for InvokerKX3 God Mode / Hybrid Backend (Free 100k req/day tier).
.DESCRIPTION
  Logs into Cloudflare, creates or reuses D1 + KV, patches wrangler.jsonc automatically,
  applies schema.sql, generates JWT_SECRET & ADMIN_TOKEN, uploads your chosen AI provider keys,
  deploys the Worker 24/7, and verifies /health.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

function Write-Step([string]$Msg) {
    Write-Host ""
    Write-Host "============================================================" -ForegroundColor DarkYellow
    Write-Host "  $Msg" -ForegroundColor Yellow
    Write-Host "============================================================" -ForegroundColor DarkYellow
}

function New-RandomHex([int]$ByteCount) {
    $bytes = New-Object byte[] $ByteCount
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return ($bytes | ForEach-Object { $_.ToString('x2') }) -join ''
}

function Put-WorkerSecret([string]$Name, [string]$Value) {
    if ([string]::IsNullOrWhiteSpace($Value)) { return }
    Write-Host "  -> Uploading secret $Name ..." -ForegroundColor Cyan
    $Value.Trim() | npx wrangler secret put $Name | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to upload secret $Name"
    }
}

Write-Host ""
Write-Host "  InvokerKX3 - Cloudflare Workers 1-Click Deploy (100k req/day FREE)" -ForegroundColor Magenta
Write-Host "  Workspace: $PSScriptRoot" -ForegroundColor DarkGray

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw "Node.js not found. Install Node.js 20+ from https://nodejs.org and re-run."
}

Write-Step "1/7: Checking npm dependencies"
if (-not (Test-Path (Join-Path $PSScriptRoot 'node_modules'))) {
    npm install
    if ($LASTEXITCODE -ne 0) { throw "npm install failed" }
} else {
    Write-Host "  node_modules already installed." -ForegroundColor Green
}

Write-Step "2/7: Cloudflare account sign-in"
$who = npx wrangler whoami 2>&1 | Out-String
if ($LASTEXITCODE -ne 0 -or $who -match 'not authenticated|You are not logged in') {
    Write-Host "  Opening browser for Cloudflare login (Free plan, no card needed)..." -ForegroundColor Cyan
    npx wrangler login
    if ($LASTEXITCODE -ne 0) { throw "wrangler login failed" }
} else {
    Write-Host "  Already logged in to Cloudflare." -ForegroundColor Green
}

Write-Step "3/7: Provisioning D1 database (kx3ag-gateway-db)"
$d1Id = $null
try {
    $d1ListRaw = npx wrangler d1 list --json 2>$null | Out-String
    if ($d1ListRaw -and $d1ListRaw.Trim().StartsWith('[')) {
        $d1List = $d1ListRaw | ConvertFrom-Json
        $existingD1 = $d1List | Where-Object { $_.name -eq 'kx3ag-gateway-db' } | Select-Object -First 1
        if ($existingD1) { $d1Id = $existingD1.uuid }
    }
} catch {}

if (-not $d1Id) {
    Write-Host "  Creating D1 database kx3ag-gateway-db..." -ForegroundColor Cyan
    $d1Out = npx wrangler d1 create kx3ag-gateway-db 2>&1 | Out-String
    Write-Host $d1Out
    if ($d1Out -match 'database_id"\s*:\s*"([0-9a-fA-F-]{36})"' -or $d1Out -match 'database_id\s*=\s*"([0-9a-fA-F-]{36})"' -or $d1Out -match '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})') {
        $d1Id = $Matches[1]
    }
}
if (-not $d1Id) {
    $d1Id = Read-Host "Could not parse D1 database_id automatically. Paste it here"
}
Write-Host "  D1 database_id: $d1Id" -ForegroundColor Green

Write-Step "4/7: Provisioning KV namespace (RATE_LIMIT_KV)"
$kvId = $null
try {
    $kvListRaw = npx wrangler kv namespace list 2>$null | Out-String
    if ($kvListRaw -and $kvListRaw.Trim().StartsWith('[')) {
        $kvList = $kvListRaw | ConvertFrom-Json
        $existingKv = $kvList | Where-Object { $_.title -match 'RATE_LIMIT_KV' } | Select-Object -First 1
        if ($existingKv) { $kvId = $existingKv.id }
    }
} catch {}

if (-not $kvId) {
    Write-Host "  Creating KV namespace RATE_LIMIT_KV..." -ForegroundColor Cyan
    $kvOut = npx wrangler kv namespace create RATE_LIMIT_KV 2>&1 | Out-String
    Write-Host $kvOut
    if ($kvOut -match '"id"\s*:\s*"([0-9a-fA-F]{32})"' -or $kvOut -match 'id\s*=\s*"([0-9a-fA-F]{32})"' -or $kvOut -match '\b([0-9a-fA-F]{32})\b') {
        $kvId = $Matches[1]
    }
}
if (-not $kvId) {
    $kvId = Read-Host "Could not parse KV id automatically. Paste it here"
}
Write-Host "  KV id: $kvId" -ForegroundColor Green

Write-Step "5/7: Updating wrangler.jsonc and applying D1 schema.sql"
$wranglerPath = Join-Path $PSScriptRoot 'wrangler.jsonc'
$rawCfg = Get-Content -Raw -Encoding UTF8 $wranglerPath
$rawCfg = [regex]::Replace($rawCfg, '"database_id"\s*:\s*"[^"]+"', "`"database_id`": `"$d1Id`"")
$rawCfg = [regex]::Replace($rawCfg, '("binding"\s*:\s*"RATE_LIMIT_KV"\s*,\s*"id"\s*:\s*)"[^"]+"', "`$1`"$kvId`"")
[System.IO.File]::WriteAllText($wranglerPath, $rawCfg, [System.Text.UTF8Encoding]::new($false))
Write-Host "  Patched wrangler.jsonc successfully." -ForegroundColor Green

npx wrangler d1 execute kx3ag-gateway-db --remote --file=./schema.sql --yes
if ($LASTEXITCODE -ne 0) { throw "Failed to apply schema.sql to D1" }

Write-Step "6/7: Generating security secrets & configuring AI provider keys"
$jwtSecret = New-RandomHex 32
$adminToken = "kx3_" + (New-RandomHex 20)

Put-WorkerSecret 'JWT_SECRET' $jwtSecret
Put-WorkerSecret 'ADMIN_TOKEN' $adminToken

Write-Host ""
Write-Host "  Enter at least ONE AI provider API key (press Enter to skip any):" -ForegroundColor White
Write-Host "  Tip: Free Gemini key -> https://aistudio.google.com/apikey" -ForegroundColor DarkGray
Write-Host "       Free OpenRouter -> https://openrouter.ai/keys" -ForegroundColor DarkGray
Write-Host "       Perplexity Sonar -> https://www.perplexity.ai/settings/api" -ForegroundColor DarkGray
Write-Host ""

$providerSecrets = @(
    @{ Name = 'GEMINI_API_KEY';     Prompt = 'GEMINI_API_KEY (Google Gemini - free tier available)' },
    @{ Name = 'PERPLEXITY_API_KEY'; Prompt = 'PERPLEXITY_API_KEY (Perplexity Sonar & web search)' },
    @{ Name = 'OPENROUTER_API_KEY'; Prompt = 'OPENROUTER_API_KEY (OpenRouter multi-model)' },
    @{ Name = 'OPENAI_API_KEY';     Prompt = 'OPENAI_API_KEY (OpenAI GPT / STT / TTS)' },
    @{ Name = 'ANTHROPIC_API_KEY';  Prompt = 'ANTHROPIC_API_KEY (Claude)' },
    @{ Name = 'TAVILY_API_KEY';     Prompt = 'TAVILY_API_KEY (Optional web search)' },
    @{ Name = 'BRAVE_API_KEY';      Prompt = 'BRAVE_API_KEY (Optional web search)' },
    @{ Name = 'ELEVENLABS_API_KEY'; Prompt = 'ELEVENLABS_API_KEY (Optional TTS voice)' }
)

$addedCount = 0
foreach ($item in $providerSecrets) {
    $val = Read-Host "  $($item.Prompt) [Enter to skip]"
    if (-not [string]::IsNullOrWhiteSpace($val)) {
        Put-WorkerSecret $item.Name $val
        $addedCount++
    }
}
if ($addedCount -eq 0) {
    Write-Host "  Warning: no AI provider key added yet. You can add one later via: npx wrangler secret put GEMINI_API_KEY" -ForegroundColor Yellow
}

Write-Step "7/7: Deploying to Cloudflare Workers (24/7)"
$deployOut = npm run deploy 2>&1 | Out-String
Write-Host $deployOut
if ($LASTEXITCODE -ne 0) { throw "Deployment failed" }

$workerUrl = $null
if ($deployOut -match '(https://[a-zA-Z0-9.-]+\.workers\.dev)') {
    $workerUrl = $Matches[1]
}

$displayUrl = if ($workerUrl) { $workerUrl } else { 'Check Cloudflare Dashboard -> Workers -> kx3ag-gateway' }
$credsFile = Join-Path $PSScriptRoot '.cloudflare-credentials.local.txt'
$summary = @"
InvokerKX3 Cloudflare Backend (deployed $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
================================================================================
Gateway URL : $displayUrl
Access Key  : $adminToken
D1 Database : $d1Id
KV Namespace: $kvId

How to connect in InvokerKX3 Android app:
  1. Open Settings -> Network
  2. Paste Gateway URL and Access Key above
  3. Tap Connect -> choose Hybrid (Cloud + Local Keys Fallback) or God Mode!
================================================================================
"@
[System.IO.File]::WriteAllText($credsFile, $summary, [System.Text.UTF8Encoding]::new($false))

if ($workerUrl) {
    Write-Host "  Verifying $workerUrl/health ..." -ForegroundColor Cyan
    try {
        $health = Invoke-RestMethod -Uri "$workerUrl/health" -TimeoutSec 10
        Write-Host "  HEALTH OK: $($health | ConvertTo-Json -Compress)" -ForegroundColor Green
    } catch {
        Write-Host "  Worker deployed; DNS may take 15-30 seconds to propagate." -ForegroundColor Yellow
    }
}

Write-Host ""
Write-Host $summary -ForegroundColor Green
Write-Host "  Saved credentials locally (git-ignored) at: $credsFile" -ForegroundColor DarkGray
