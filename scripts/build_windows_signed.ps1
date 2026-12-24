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
    $pubkey = (Get-Content -Raw "$key.pub").Trim()
  } else {
    if (-not $env:DAYLOOP_WINDOWS_UPDATER_PUBLIC_KEY -or -not $env:TAURI_SIGNING_PRIVATE_KEY -or -not $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD) {
      throw 'Configure the protected dayloop-windows-release environment signing keys before publishing a real installer.'
    }
    $pubkey = $env:DAYLOOP_WINDOWS_UPDATER_PUBLIC_KEY.Trim()
  }
  if ($pubkey -notmatch '^[A-Za-z0-9+/=]+$') { throw 'Invalid Tauri public signing key.' }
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
