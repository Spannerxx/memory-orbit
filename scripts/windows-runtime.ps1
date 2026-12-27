# Only for disposable Windows CI runners. Never run an installer or use a DSH profile.
param([Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+-rc\.\d+$')][string]$Version)
$ErrorActionPreference = 'Stop'
if (-not $env:GITHUB_ENV -or -not $env:RUNNER_TEMP) { throw 'Expected GitHub Actions' }
$directory = Join-Path $env:RUNNER_TEMP "orbit-dsh-$Version"
New-Item -ItemType Directory -Path $directory | Out-Null
$exe = Join-Path $directory 'desktop.exe'
$url = "https://download.deepseek.com/dsh-desk/bin/win-x64/deepseek-harness-$Version-win-x64.exe"
curl.exe --fail --location --proto '=https' --max-time 180 --retry 2 --silent --show-error --output $exe $url
if ($LASTEXITCODE -ne 0) { throw "DSH $Version download failed" }
$signature = Get-AuthenticodeSignature -LiteralPath $exe
if ($signature.Status -ne 'Valid') { throw "DSH signature $($signature.Status)" }
Write-Output $signature.SignerCertificate.Subject
7z.exe x $exe "-o$directory" '-ir!app*.7z' '-ir!app.asar' -y
if ($LASTEXITCODE -ne 0) { throw 'Cannot extract installer' }
$inner = Get-ChildItem $directory -Recurse -Filter 'app*.7z' | Select-Object -First 1
if ($inner) {
  7z.exe x $inner.FullName "-o$directory" '-ir!app.asar' -y
  if ($LASTEXITCODE -ne 0) { throw 'Cannot extract app.asar' }
}
$bundle = Get-ChildItem $directory -Recurse -Filter app.asar | Select-Object -First 1
if (-not $bundle) { throw 'Missing DSH archive' }
"DSH_ASAR=$($bundle.FullName)" | Out-File -FilePath $env:GITHUB_ENV -Encoding utf8 -Append
