param([switch]$Fixture, [switch]$SignOnly)
$ErrorActionPreference = 'Stop'
if ($Fixture -and $SignOnly) { throw 'Fixture and SignOnly cannot be combined.' }
$folder = Join-Path $env:RUNNER_TEMP ([guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $folder | Out-Null
$publicOutput = Join-Path $PSScriptRoot '../dist/windows-public-key.txt'
Push-Location (Join-Path $PSScriptRoot '../desktop')
try {
  if ($Fixture) {
    $key = Join-Path $folder 'fixture.key'
    $fixturePassword = [guid]::NewGuid().ToString('N')
    npm exec -- tauri signer generate --ci --write-keys $key --password $fixturePassword | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not create a temporary fixture signing key.' }
    $env:DAYLOOP_WINDOWS_UPDATER_PUBLIC_KEY = (Get-Content -Raw "$key.pub").Trim()
  }

  if (-not $SignOnly) {
    # Build independently of the private key; only public trust material enters compilation.
    Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY -ErrorAction SilentlyContinue
    Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD -ErrorAction SilentlyContinue
    $pubkey = python (Join-Path $PSScriptRoot 'windows_signing_config.py') --public-only
    if ($LASTEXITCODE -ne 0) {
      if ($Fixture) { throw 'Fixture public key invalid.' }
      Write-Warning 'Updater public key unavailable. Building a manual installer without an update trust key.'
      $pubkey = ''
    }
    $config = Join-Path $folder 'installer.json'
    @{ bundle = @{ createUpdaterArtifacts = $false }; plugins = @{ updater = @{ pubkey = [string]$pubkey } } } |
      ConvertTo-Json -Depth 8 | Set-Content -Encoding utf8NoBOM $config
    npm run build -- --config $config
    if ($LASTEXITCODE -ne 0) { throw 'Tauri installer build failed.' }
    New-Item -ItemType Directory -Path (Split-Path $publicOutput) -Force | Out-Null
    [System.IO.File]::WriteAllText($publicOutput, [string]$pubkey, [System.Text.Encoding]::ASCII)
    if (-not $Fixture) { return }
    $env:TAURI_SIGNING_PRIVATE_KEY = (Get-Content -Raw $key).Trim()
    $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = $fixturePassword
  }

  # Sign the exact already-built NSIS installer, never a second build.
  if (-not $env:TAURI_SIGNING_PRIVATE_KEY -or -not $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD) {
    throw 'Persistent signing key or password unavailable; manual installer only.'
  }
  $normalizedJson = python (Join-Path $PSScriptRoot 'windows_signing_config.py')
  if ($LASTEXITCODE -ne 0) { throw 'Signing-key format check failed; manual installer only.' }
  $normalized = $normalizedJson | ConvertFrom-Json
  $env:TAURI_SIGNING_PRIVATE_KEY = $normalized.private
  $pubkey = $normalized.public
  $env:DAYLOOP_WINDOWS_UPDATER_PUBLIC_KEY = $pubkey
  $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD.TrimEnd([char[]]"`r`n")
  Remove-Variable normalized,normalizedJson
  if (-not (Test-Path $publicOutput) -or (Get-Content -Raw $publicOutput) -cne $pubkey) {
    throw 'Configured public key does not match the trust key embedded in the installer.'
  }
  $installers = @(Get-ChildItem src-tauri/target/release/bundle/nsis/*.exe -File)
  if ($installers.Count -ne 1) { throw 'Expected exactly one NSIS installer to sign.' }
  $installer = $installers[0].FullName
  Remove-Item "$installer.sig" -ErrorAction SilentlyContinue
  npm exec -- tauri signer sign $installer | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Installer signing failed; confirm the key and password.' }
  python (Join-Path $PSScriptRoot 'windows_signing_config.py') "$installer.sig"
  if ($LASTEXITCODE -ne 0) { throw 'Installer signature key identity mismatch.' }
  Write-Host 'Updater signature produced. Independent verification is required before feed promotion.'
} finally {
  Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY -ErrorAction SilentlyContinue
  Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD -ErrorAction SilentlyContinue
  Pop-Location
  Remove-Item $folder -Force -Recurse
}
