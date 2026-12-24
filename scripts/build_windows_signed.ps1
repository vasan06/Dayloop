param([switch]$Fixture)
$ErrorActionPreference = 'Stop'
$folder = Join-Path $env:RUNNER_TEMP ([guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $folder | Out-Null
Push-Location (Join-Path $PSScriptRoot '../desktop')
try {
  if ($Fixture) {
    $key = Join-Path $folder 'fixture.key'
    # PR builds never receive the production signing key. The fixture is disposable.
    $fixturePassword = [guid]::NewGuid().ToString('N')
    npm exec -- tauri signer generate --ci --write-keys $key --password $fixturePassword | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not create a temporary fixture signing key.' }
    $env:TAURI_SIGNING_PRIVATE_KEY = (Get-Content -Raw $key).Trim()
    $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = $fixturePassword
    $env:DAYLOOP_WINDOWS_UPDATER_PUBLIC_KEY = (Get-Content -Raw "$key.pub").Trim()
  } else {
    if (-not $env:DAYLOOP_WINDOWS_UPDATER_PUBLIC_KEY -or -not $env:TAURI_SIGNING_PRIVATE_KEY -or -not $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD) {
      throw 'Configure the protected dayloop-windows-release environment signing keys before publishing a real installer.'
    }
  }
  # Capture the normalized key pair; do not log or echo this response.
  $normalizedJson = python (Join-Path $PSScriptRoot 'windows_signing_config.py')
  if ($LASTEXITCODE -ne 0) { throw 'Signing-key format preflight failed; check the exact secret and variable values.' }
  $normalized = $normalizedJson | ConvertFrom-Json
  $env:TAURI_SIGNING_PRIVATE_KEY = $normalized.private
  $pubkey = $normalized.public
  $env:DAYLOOP_WINDOWS_UPDATER_PUBLIC_KEY = $pubkey
  $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD.TrimEnd([char[]]"`r`n")
  Remove-Variable normalized,normalizedJson
  # Check the actual key/passphrase before compiling any Rust or packaging NSIS.
  $probe = Join-Path $folder 'signing-probe.txt'
  Set-Content -Path $probe -Value 'DayLoop Windows signing check' -Encoding ascii
  npm exec -- tauri signer sign $probe | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Signing preflight failed; confirm the key and password came from the same generated pair.' }
  python (Join-Path $PSScriptRoot 'windows_signing_config.py') "$probe.sig"
  if ($LASTEXITCODE -ne 0) { throw 'Signing preflight public-key identity mismatch.' }
  Write-Host 'Updater signing preflight passed.'
  $config = Join-Path $folder 'updater.json'
  @{ plugins = @{ updater = @{ pubkey = $pubkey } } } | ConvertTo-Json -Depth 8 | Set-Content -Encoding utf8NoBOM $config
  npm run build -- --config $config
  if ($LASTEXITCODE -ne 0) { throw 'Tauri signed build failed.' }
  # Public material only, used to independently verify the produced signature.
  $publicOutput = Join-Path $PSScriptRoot '../dist/windows-public-key.txt'
  New-Item -ItemType Directory -Path (Split-Path $publicOutput) -Force | Out-Null
  Set-Content -Path $publicOutput -Value $pubkey -Encoding ascii -NoNewline
} finally {
  Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY -ErrorAction SilentlyContinue
  Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD -ErrorAction SilentlyContinue
  Pop-Location
  Remove-Item $folder -Force -Recurse
}
