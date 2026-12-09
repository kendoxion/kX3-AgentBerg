<#
.SYNOPSIS
  1-Click Cloudflare Workers Auto-Deploy for InvokerKX3 God Mode / Hybrid Backend (Free 100k req/day tier).
.DESCRIPTION
  Fixes Windows IPv6/proxy timeouts, avoids PowerShell 5.1 NativeCommandError crashes,
  signs into Cloudflare (OAuth or API Token), creates or reuses D1 + KV, patches wrangler.jsonc,
  applies schema.sql, generates JWT_SECRET & ADMIN_TOKEN, uploads AI provider keys, and deploys 24/7.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Continue'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
if (Get-Variable -Name PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue) {
    $PSNativeCommandUseErrorActionPreference = $false
}
Set-Location $PSScriptRoot

# Force IPv4-first DNS and disable Node 24 Happy Eyeballs autoSelectFamily
# (fixes "The request to Cloudflare's API timed out" on Windows + Node 24 + Wrangler 4)
$nodeFlags = @('--dns-result-order=ipv4first', '--no-network-family-autoselection')
foreach ($flag in $nodeFlags) {
    if (-not $env:NODE_OPTIONS) {
        $env:NODE_OPTIONS = $flag
    } elseif ($env:NODE_OPTIONS -notmatch [regex]::Escape($flag)) {
        $env:NODE_OPTIONS = "$($env:NODE_OPTIONS) $flag"
    }
}
$env:WRANGLER_SEND_METRICS = 'false'

# Auto-detect active Windows system proxy (for VPN / proxy clients like Clash, v2rayN, Hiddify, etc.)
if (-not $env:HTTPS_PROXY -and -not $env:https_proxy) {
    try {
        $inet = Get-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' -ErrorAction SilentlyContinue
        if ($inet -and $inet.ProxyEnable -eq 1 -and -not [string]::IsNullOrWhiteSpace($inet.ProxyServer)) {
            $rawProxy = $inet.ProxyServer.Trim()
            if ($rawProxy -match 'https=([^;]+)') {
                $proxyAddr = $Matches[1]
            } elseif ($rawProxy -match 'http=([^;]+)') {
                $proxyAddr = $Matches[1]
            } else {
                $proxyAddr = ($rawProxy -split ';')[0]
            }
            if ($proxyAddr -notmatch '^https?://') {
                $proxyAddr = "http://$proxyAddr"
            }
            $env:HTTPS_PROXY = $proxyAddr
            $env:HTTP_PROXY = $proxyAddr
            Write-Host "  Detected Windows proxy -> $proxyAddr" -ForegroundColor DarkCyan
        }
    } catch {}
}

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

function Get-WranglerCmd() {
    $localCmd = Join-Path $PSScriptRoot 'node_modules\.bin\wrangler.cmd'
    if (Test-Path $localCmd) { return $localCmd }
    return 'npx'
}

function Invoke-Wrangler {
    param(
        [Parameter(Mandatory = $true)][string[]]$ArgsList,
        [string]$StdInText = $null,
        [int]$Retries = 3,
        [switch]$Interactive
    )
    $bin = Get-WranglerCmd
    $fullArgs = if ($bin -eq 'npx') { @('wrangler') + $ArgsList } else { $ArgsList }

    if ($Interactive) {
        & $bin @fullArgs
        return [pscustomobject]@{ ExitCode = $LASTEXITCODE; Output = '' }
    }

    $lastExit = 1
    $lastOut = ''
    for ($attempt = 1; $attempt -le $Retries; $attempt++) {
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = 'cmd.exe'
        $escapedArgs = ($fullArgs | ForEach-Object {
            if ($_ -match '\s') { '"' + ($_ -replace '"', '\"') + '"' } else { $_ }
        }) -join ' '
        $psi.Arguments = "/d /s /c `"`"$bin`" $escapedArgs`""
        $psi.WorkingDirectory = $PSScriptRoot
        $psi.UseShellExecute = $false
        $psi.RedirectStandardOutput = $true
        $psi.RedirectStandardError = $true
        $psi.RedirectStandardInput = ($null -ne $StdInText)
        $psi.CreateNoWindow = $true

        $proc = [System.Diagnostics.Process]::Start($psi)
        if ($null -ne $StdInText) {
            $proc.StandardInput.WriteLine($StdInText)
            $proc.StandardInput.Close()
        }
        $stdoutTask = $proc.StandardOutput.ReadToEndAsync()
        $stderrTask = $proc.StandardError.ReadToEndAsync()
        $proc.WaitForExit()

        $lastExit = $proc.ExitCode
        $lastOut = ($stdoutTask.Result + "`n" + $stderrTask.Result).Trim()

        if ($lastExit -eq 0) {
            return [pscustomobject]@{ ExitCode = 0; Output = $lastOut }
        }
        if ($attempt -lt $Retries -and $lastOut -match 'timed out|ETIMEDOUT|ECONNRESET|fetch failed|502|503|504') {
            Write-Host "  Cloudflare API timeout (attempt $attempt/$Retries). Retrying in 3s..." -ForegroundColor Yellow
            Start-Sleep -Seconds 3
            continue
        }
        break
    }
    return [pscustomobject]@{ ExitCode = $lastExit; Output = $lastOut }
}

function Put-WorkerSecret([string]$Name, [string]$Value) {
    if ([string]::IsNullOrWhiteSpace($Value)) { return }
    Write-Host "  -> Uploading secret $Name ..." -ForegroundColor Cyan
    $res = Invoke-Wrangler -ArgsList @('secret', 'put', $Name) -StdInText $Value.Trim() -Retries 3
    if ($res.ExitCode -ne 0) {
        Write-Host $res.Output -ForegroundColor Red
        throw "Failed to upload secret $Name"
    }
}

try {
    Write-Host ""
    Write-Host "  InvokerKX3 - Cloudflare Workers 1-Click Deploy (100k req/day FREE)" -ForegroundColor Magenta
    Write-Host "  Workspace: $PSScriptRoot" -ForegroundColor DarkGray
    Write-Host "  DNS mode : ipv4first (Windows timeout fix enabled)" -ForegroundColor DarkGray

    if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
        throw "Node.js not found. Install Node.js 20+ from https://nodejs.org and re-run."
    }

    Write-Step "1/7: Checking npm dependencies"
    if (-not (Test-Path (Join-Path $PSScriptRoot 'node_modules\.bin\wrangler.cmd'))) {
        & npm install
        if ($LASTEXITCODE -ne 0) { throw "npm install failed" }
    } else {
        Write-Host "  node_modules already installed." -ForegroundColor Green
    }

    Write-Step "2/7: Cloudflare account sign-in"
    $who = Invoke-Wrangler -ArgsList @('whoami') -Retries 2
    $isAuthed = ($who.ExitCode -eq 0 -and $who.Output -notmatch 'not authenticated|You are not logged in|timed out')

    if (-not $isAuthed) {
        if ($who.Output -match 'timed out|ETIMEDOUT|fetch failed') {
            Write-Host "  Note: api.cloudflare.com timed out on initial check." -ForegroundColor Yellow
            Write-Host "  If you use a VPN/proxy, make sure it is active (or enter proxy below)." -ForegroundColor DarkGray
            $customProxy = Read-Host "  Optional HTTP/HTTPS proxy (e.g. http://127.0.0.1:7890) [Enter to skip]"
            if (-not [string]::IsNullOrWhiteSpace($customProxy)) {
                $env:HTTPS_PROXY = $customProxy.Trim()
                $env:HTTP_PROXY = $customProxy.Trim()
                Write-Host "  Using proxy: $($env:HTTPS_PROXY)" -ForegroundColor Cyan
            }
        }

        Write-Host "  Choose Cloudflare sign-in method:" -ForegroundColor White
        Write-Host "    [1] Browser login (wrangler login - recommended)" -ForegroundColor Cyan
        Write-Host "    [2] Paste Cloudflare API Token (from dash.cloudflare.com/profile/api-tokens)" -ForegroundColor Cyan
        $choice = Read-Host "  Select 1 or 2 [default: 1]"

        if ($choice -eq '2') {
            Write-Host "  Create token -> https://dash.cloudflare.com/profile/api-tokens (Template: Edit Cloudflare Workers + D1)" -ForegroundColor DarkGray
            $cfToken = Read-Host "  Paste CLOUDFLARE_API_TOKEN"
            if ([string]::IsNullOrWhiteSpace($cfToken)) { throw "Empty CLOUDFLARE_API_TOKEN" }
            $env:CLOUDFLARE_API_TOKEN = $cfToken.Trim()
        } else {
            Write-Host "  Opening browser for Cloudflare login (Free plan, no card needed)..." -ForegroundColor Cyan
            $loginRes = Invoke-Wrangler -ArgsList @('login') -Interactive
            if ($loginRes.ExitCode -ne 0) {
                Write-Host "  Browser login did not complete. Falling back to API Token..." -ForegroundColor Yellow
                $cfToken = Read-Host "  Paste CLOUDFLARE_API_TOKEN (or press Enter to abort)"
                if ([string]::IsNullOrWhiteSpace($cfToken)) { throw "Cloudflare authentication cancelled" }
                $env:CLOUDFLARE_API_TOKEN = $cfToken.Trim()
            }
        }

        $verifyWho = Invoke-Wrangler -ArgsList @('whoami') -Retries 3
        if ($verifyWho.ExitCode -ne 0) {
            Write-Host $verifyWho.Output -ForegroundColor Red
            throw "Could not reach Cloudflare API (api.cloudflare.com). Check your internet/VPN connection and try again."
        }
        Write-Host "  Cloudflare login verified!" -ForegroundColor Green
    } else {
        Write-Host "  Already logged in to Cloudflare." -ForegroundColor Green
    }

    Write-Step "3/7: Provisioning D1 database (kx3ag-gateway-db)"
    $d1Id = $null
    $d1ListRes = Invoke-Wrangler -ArgsList @('d1', 'list', '--json') -Retries 3
    if ($d1ListRes.ExitCode -eq 0 -and $d1ListRes.Output -match '\[') {
        try {
            $jsonStart = $d1ListRes.Output.IndexOf('[')
            $d1List = $d1ListRes.Output.Substring($jsonStart) | ConvertFrom-Json
            $existingD1 = $d1List | Where-Object { $_.name -eq 'kx3ag-gateway-db' } | Select-Object -First 1
            if ($existingD1) { $d1Id = $existingD1.uuid }
        } catch {}
    }

    if (-not $d1Id) {
        Write-Host "  Creating D1 database kx3ag-gateway-db..." -ForegroundColor Cyan
        $d1Res = Invoke-Wrangler -ArgsList @('d1', 'create', 'kx3ag-gateway-db') -Retries 3
        Write-Host $d1Res.Output
        if ($d1Res.Output -match 'database_id"\s*:\s*"([0-9a-fA-F-]{36})"' -or $d1Res.Output -match 'database_id\s*=\s*"([0-9a-fA-F-]{36})"' -or $d1Res.Output -match '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})') {
            $d1Id = $Matches[1]
        }
    }
    if (-not $d1Id) {
        $d1Id = Read-Host "  Could not parse D1 database_id automatically. Paste it here"
    }
    if ([string]::IsNullOrWhiteSpace($d1Id)) { throw "D1 database_id is required" }
    Write-Host "  D1 database_id: $d1Id" -ForegroundColor Green

    Write-Step "4/7: Provisioning KV namespace (RATE_LIMIT_KV)"
    $kvId = $null
    $kvListRes = Invoke-Wrangler -ArgsList @('kv', 'namespace', 'list') -Retries 3
    if ($kvListRes.ExitCode -eq 0 -and $kvListRes.Output -match '\[') {
        try {
            $jsonStart = $kvListRes.Output.IndexOf('[')
            $kvList = $kvListRes.Output.Substring($jsonStart) | ConvertFrom-Json
            $existingKv = $kvList | Where-Object { $_.title -match 'RATE_LIMIT_KV' } | Select-Object -First 1
            if ($existingKv) { $kvId = $existingKv.id }
        } catch {}
    }

    if (-not $kvId) {
        Write-Host "  Creating KV namespace RATE_LIMIT_KV..." -ForegroundColor Cyan
        $kvRes = Invoke-Wrangler -ArgsList @('kv', 'namespace', 'create', 'RATE_LIMIT_KV') -Retries 3
        Write-Host $kvRes.Output
        if ($kvRes.Output -match '"id"\s*:\s*"([0-9a-fA-F]{32})"' -or $kvRes.Output -match 'id\s*=\s*"([0-9a-fA-F]{32})"' -or $kvRes.Output -match '\b([0-9a-fA-F]{32})\b') {
            $kvId = $Matches[1]
        }
    }
    if (-not $kvId) {
        $kvId = Read-Host "  Could not parse KV id automatically. Paste it here"
    }
    if ([string]::IsNullOrWhiteSpace($kvId)) { throw "KV namespace id is required" }
    Write-Host "  KV id: $kvId" -ForegroundColor Green

    Write-Step "5/7: Updating wrangler.jsonc and applying D1 schema.sql"
    $wranglerPath = Join-Path $PSScriptRoot 'wrangler.jsonc'
    $rawCfg = Get-Content -Raw -Encoding UTF8 $wranglerPath
    $rawCfg = [regex]::Replace($rawCfg, '"database_id"\s*:\s*"[^"]+"', "`"database_id`": `"$d1Id`"")
    $rawCfg = [regex]::Replace($rawCfg, '("binding"\s*:\s*"RATE_LIMIT_KV"\s*,\s*"id"\s*:\s*)"[^"]+"', "`$1`"$kvId`"")
    [System.IO.File]::WriteAllText($wranglerPath, $rawCfg, [System.Text.UTF8Encoding]::new($false))
    Write-Host "  Patched wrangler.jsonc successfully." -ForegroundColor Green

    $sqlRaw = Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot 'schema.sql')
    $sqlOneLine = (($sqlRaw -replace '(?m)^\s*--.*$', '') -replace '\r?\n', ' ' -replace '\s+', ' ').Trim()
    $schemaRes = Invoke-Wrangler -ArgsList @('d1', 'execute', 'kx3ag-gateway-db', '--remote', '--yes', '--command', $sqlOneLine) -Retries 3
    if ($schemaRes.ExitCode -ne 0) {
        Write-Host $schemaRes.Output -ForegroundColor Red
        throw "Failed to apply schema.sql to D1"
    }
    Write-Host "  D1 schema applied via direct API." -ForegroundColor Green

    Write-Step "6/7: Deploying Worker to Cloudflare (24/7)"
    $deployRes = Invoke-Wrangler -ArgsList @('deploy') -Retries 3
    if ($deployRes.ExitCode -ne 0 -and $deployRes.Output -match 'register a workers\.dev subdomain') {
        Write-Host "  First-time Cloudflare Workers setup detected — switching to interactive deploy so you can pick your free *.workers.dev subdomain..." -ForegroundColor Yellow
        $inter = Invoke-Wrangler -ArgsList @('deploy') -Interactive
        if ($inter.ExitCode -ne 0) {
            Write-Host "  Or register your free subdomain in browser: https://dash.cloudflare.com/248d76c59a2046069db39a69cd1ead1f/workers/onboarding" -ForegroundColor Cyan
            throw "Deployment failed (register workers.dev subdomain first)"
        }
        $deployRes = Invoke-Wrangler -ArgsList @('deploy') -Retries 2
    }
    Write-Host $deployRes.Output
    if ($deployRes.ExitCode -ne 0) { throw "Deployment failed" }

    $workerUrl = $null
    if ($deployRes.Output -match '(https://[a-zA-Z0-9.-]+\.workers\.dev)') {
        $workerUrl = $Matches[1]
    }

    Write-Step "7/7: Generating security secrets & configuring AI provider keys"
    $jwtSecret = New-RandomHex 32
    $adminToken = "kx3_" + (New-RandomHex 20)

    Put-WorkerSecret 'JWT_SECRET' $jwtSecret
    Put-WorkerSecret 'ADMIN_TOKEN' $adminToken

    Write-Host ""
    Write-Host "  Enter at least ONE AI provider API key (press Enter to skip any):" -ForegroundColor White
    Write-Host "  Free Gemini key   -> https://aistudio.google.com/apikey" -ForegroundColor DarkGray
    Write-Host "  Free OpenRouter   -> https://openrouter.ai/keys" -ForegroundColor DarkGray
    Write-Host "  Perplexity Sonar  -> https://www.perplexity.ai/settings/api" -ForegroundColor DarkGray
    Write-Host ""

    $providerSecrets = @(
        @{ Name = 'GEMINI_API_KEY';     Prompt = 'GEMINI_API_KEY (Google Gemini - free tier)' },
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
        Write-Host "  Note: no AI provider key added yet. Add later anytime via: npx wrangler secret put GEMINI_API_KEY" -ForegroundColor Yellow
    }

    $displayUrl = if ($workerUrl) { $workerUrl } else { 'Check Cloudflare Dashboard -> Workers -> kx3ag-gateway' }
    $setupLink = $null
    $setupQr = $null
    $setupTs = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()

    if ($workerUrl) {
        $setupScript = Join-Path $PSScriptRoot 'scripts\setup-link.mjs'
        if (Test-Path $setupScript) {
            try {
                $setupJsonRaw = & node $setupScript --url $workerUrl --key $adminToken --ts $setupTs --json
                if ($LASTEXITCODE -eq 0 -and -not [string]::IsNullOrWhiteSpace($setupJsonRaw)) {
                    $setupObj = $setupJsonRaw | ConvertFrom-Json
                    $setupLink = $setupObj.link
                    $setupQr = $setupObj.qr
                }
            } catch {}
        }
        # Fallback pure-PowerShell HMAC-SHA256 signing if setup-link.mjs was unavailable
        if (-not $setupLink) {
            $cleanUrl = $workerUrl.Trim().TrimEnd('/')
            $hmac = New-Object System.Security.Cryptography.HMACSHA256 (,[System.Text.Encoding]::UTF8.GetBytes($adminToken.Trim()))
            try {
                $hashBytes = $hmac.ComputeHash([System.Text.Encoding]::UTF8.GetBytes("$cleanUrl|$setupTs"))
                $sigHex = ($hashBytes | ForEach-Object { $_.ToString('x2') }) -join ''
            } finally {
                $hmac.Dispose()
            }
            $encUrl = [Uri]::EscapeDataString($cleanUrl)
            $encKey = [Uri]::EscapeDataString($adminToken.Trim())
            $setupLink = "kx3://setup?url=$encUrl&key=$encKey&ts=$setupTs&sig=$sigHex"
        }
    }

    $credsFile = Join-Path $PSScriptRoot '.cloudflare-credentials.local.txt'
    $setupLine = if ($setupLink) { "Setup Link  : $setupLink`n" } else { '' }
    $summary = @"
InvokerKX3 Cloudflare Backend (deployed $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
================================================================================
Gateway URL : $displayUrl
Access Key  : $adminToken
$setupLine D1 Database : $d1Id
KV Namespace: $kvId

How to connect in InvokerKX3 Android app:
  1. Open Settings -> Network
  2. Scan the QR code below OR paste the kx3://setup?... link (or enter Gateway URL + Access Key manually)
  3. Tap Connect -> choose Hybrid (Cloud + Local Keys Fallback) or God Mode!
================================================================================
"@
    [System.IO.File]::WriteAllText($credsFile, $summary, [System.Text.UTF8Encoding]::new($false))

    if ($workerUrl) {
        Write-Host "  Verifying $workerUrl/health ..." -ForegroundColor Cyan
        try {
            $health = Invoke-RestMethod -Uri "$workerUrl/health" -TimeoutSec 15
            Write-Host "  HEALTH OK: $($health | ConvertTo-Json -Compress)" -ForegroundColor Green
        } catch {
            Write-Host "  Worker deployed; DNS may take 15-30 seconds to propagate." -ForegroundColor Yellow
        }
    }

    Write-Host ""
    Write-Host $summary -ForegroundColor Green

    if ($setupQr) {
        Write-Host "============================================================" -ForegroundColor DarkYellow
        Write-Host "  QUICK CONNECT QR CODE (Settings -> Network -> Scan QR)" -ForegroundColor Yellow
        Write-Host "============================================================" -ForegroundColor DarkYellow
        Write-Host ""
        Write-Host $setupQr -ForegroundColor White
        Write-Host ""
    }
    if ($setupLink) {
        Write-Host "  Signed Deep Link (copy & paste into InvokerKX3):" -ForegroundColor Cyan
        Write-Host "  $setupLink" -ForegroundColor White
        Write-Host ""
    }

    Write-Host "  Saved credentials locally (git-ignored) at: $credsFile" -ForegroundColor DarkGray
} catch {
    Write-Host ""
    Write-Host "ERROR: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host "Tip: If api.cloudflare.com is blocked/slow on your ISP, enable your VPN or enter your local proxy when prompted." -ForegroundColor Yellow
    exit 1
}
