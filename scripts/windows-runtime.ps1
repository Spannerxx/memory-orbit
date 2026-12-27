# Only for disposable Windows CI runners. Never run an installer or use a DSH profile.
param([Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+-rc\.\d+$')][string]$Version)
$ErrorActionPreference = 'Stop'
if (-not $env:GITHUB_ENV -or -not $env:RUNNER_TEMP) { throw 'Expected GitHub Actions' }
$directory = Join-Path $env:RUNNER_TEMP "orbit-dsh-$Version"
New-Item -ItemType Directory -Path $directory | Out-Null
$exe = Join-Path $directory 'desktop.exe'
$url = "https://download.deepseek.com/dsh-desk/bin/win-x64/deepseek-harness-$Version-win-x64.exe"
curl.exe --fail --location --proto '=https' --max-time 180 --retry 2 --silent --show-error --output $exe $url
# Older releases can disappear from the vendor CDN. Only accept pinned
# archive files with a valid vendor signature, then check the ASAR version.
$archived = @{
  '0.2.2-rc.1' = '830947f8996dc05d991ca9133fff4d3400073e47b9cfa6507754867e79482b23'
  '0.2.2-rc.3' = '786c9b26050c35b62c7be6a01dee2541dc1c2c5d9bd5f2dbe77beeeb8d50704e'
  '0.2.2-rc.5' = '013e28bc8c714749331308386d814108336851914d243aa6bcfd14de1ab30923'
  '0.3.0-rc.1' = 'e0e8f12f07121ea5205a31ae396bb527f26d1f6792480dcdaca32029b766ff14'
  '0.3.0-rc.2' = '4fe6938d392f2620ef1b80542ddbff8ad6a23893356a255e5ef1e495cb7b2dd9'
  '0.3.0-rc.3' = 'c1aa5be8febe858da8ced39e400efe841e3b07e3db2d8858b8b181b5f2a10593'
  '0.3.0-rc.4' = '3fecf421897df50603e2a559ca900212b5274d629ab2621dba8c64478a5d2e0f'
  '0.3.0-rc.5' = '1120cc9f3b0f3e115605cce5405c8786edacf31c406aa578e9baac1e51c0b83e'
  '0.4.0-rc.1' = '7c958eaca7f116af43b3a22cfefa0f432dbddcbb7db39c7ac277cfe906792a24'
}
if ($LASTEXITCODE -ne 0) {
  if (-not $archived.ContainsKey($Version)) { throw 'No pinned archive' }
  Write-Output "Using pinned archive for $Version"
  $mirror = "https://github.com/Britripe/deepseek-harness-desktop/releases/download/v$Version/deepseek-harness-$Version-win-x64.exe"
  curl.exe --fail --location --proto '=https' --max-time 180 --retry 2 --silent --show-error --output $exe $mirror
  if ($LASTEXITCODE -ne 0) { throw "DSH $Version archive unavailable" }
  if ((Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash -ne $archived[$Version]) { throw 'Invalid archive digest' }
}
$signature = Get-AuthenticodeSignature -LiteralPath $exe
if ($signature.Status -ne 'Valid') { throw "DSH signature $($signature.Status)" }
if ($signature.SignerCertificate.Subject -notlike '*O="Hangzhou DeepSeek Artificial Intelligence Co., Ltd."*') {
  throw 'Unexpected DSH publisher'
}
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
