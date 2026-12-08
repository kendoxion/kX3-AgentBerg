param(
    [string]$OutDir = "e:\agentkx3\dist"
)
$ErrorActionPreference = 'Stop'
$git = "C:\Program Files\Git\cmd\git.exe"
New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
$zipPath = Join-Path $OutDir "source.code.zip"
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
& $git archive --format=zip --output="$zipPath" HEAD
Write-Output "Created $zipPath ($([math]::Round((Get-Item $zipPath).Length / 1MB, 2)) MB)"
