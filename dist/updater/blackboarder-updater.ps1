<#
  Blackboarder updater for Windows.

  -Install     (run by update.bat) downloads the latest extension from GitHub into this folder and
               registers the update helper with Chrome, Edge, Brave and Chromium, so the extension
               can update itself from then on.
  -NativeHost  (run by host.bat when the extension asks) answers one native message:
               {"type":"ping"} or {"type":"update"}.

  The extension folder is the parent of the folder this script is in, or dist/ next to it when
  the script runs from a git clone's own updater/ folder. Inside a git clone the helper updates
  with git pull --ff-only, and only when that cannot lose work (on main, nothing uncommitted).
#>
param(
  [switch]$Install,
  [switch]$NativeHost
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$HostName = 'com.blackboarder.updater'
$ZipUrl = 'https://github.com/yvs1n/courseboarder-extension/archive/refs/heads/main.zip'
$ScriptParent = Split-Path -Parent $PSScriptRoot
# Run from a git clone's own updater/ folder, the browser loads dist/ next to it
$ExtDir = $ScriptParent
if (-not (Test-Path -LiteralPath (Join-Path $ScriptParent 'manifest.json')) -and (Test-Path -LiteralPath (Join-Path $ScriptParent 'dist\manifest.json'))) {
  $ExtDir = Join-Path $ScriptParent 'dist'
}
$HelperVersion = 1

function Get-RepoDir {
  if (Test-Path -LiteralPath (Join-Path $ExtDir '.git')) { return $ExtDir }
  $parent = Split-Path -Parent $ExtDir
  if ($parent -and (Test-Path -LiteralPath (Join-Path $parent '.git'))) { return $parent }
  return $ExtDir
}

function Test-DevCheckout {
  # A folder inside a git clone is updated with git pull + npm run build, not by replacing files
  if (Test-Path -LiteralPath (Join-Path $ExtDir '.git')) { return $true }
  $parent = Split-Path -Parent $ExtDir
  if ($parent -and (Test-Path -LiteralPath (Join-Path $parent '.git'))) { return $true }
  return $false
}

function Read-VersionFile([string]$file) {
  if (-not (Test-Path -LiteralPath $file)) { return $null }
  try { return Get-Content -LiteralPath $file -Raw -Encoding UTF8 | ConvertFrom-Json } catch { return $null }
}

function Get-GitText([string[]]$gitArgs) {
  # Output never reaches stdout, which carries the native messages
  return ((& git -C (Get-RepoDir) @gitArgs 2>$null) | Out-String).Trim()
}

function Update-GitCheckout {
  # Built files are committed, so a fast-forward pull is the whole update. Anything that could
  # lose work (another branch, uncommitted edits, local commits) is left alone.
  $ErrorActionPreference = 'Continue'
  $skip = { param($why) @{ ok = $false; code = 'dev-checkout'; error = $why } }
  if (-not (Get-Command git -ErrorAction SilentlyContinue)) { return & $skip 'This folder is a git clone, but git was not found. Run git pull yourself.' }
  $branch = Get-GitText @('rev-parse', '--abbrev-ref', 'HEAD')
  if ($branch -ne 'main') { return & $skip "The git clone is on branch '$branch', not main, so it was not updated." }
  if (Get-GitText @('status', '--porcelain', '--untracked-files=no')) { return & $skip 'The git clone has uncommitted changes, so it was not updated. Commit or stash them, then run git pull.' }
  $before = Get-GitText @('rev-parse', 'HEAD')
  $repoDir = Get-RepoDir
  & git -C $repoDir pull --ff-only --quiet origin main 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) { return & $skip 'git pull --ff-only failed (the clone has commits GitHub does not). Run git pull yourself.' }
  $info = Read-VersionFile (Join-Path $ExtDir 'version.json')
  return @{ ok = $true; changed = ($before -ne (Get-GitText @('rev-parse', 'HEAD'))); build = $(if ($info) { $info.build } else { $null }) }
}

function Remove-StaleExtensionFiles([string]$TargetDir, $KeepFiles) {
  $isRepoCheckout = (Test-Path -LiteralPath (Join-Path $TargetDir '.git')) -or (Test-Path -LiteralPath (Join-Path $TargetDir 'package.json'))
  if ($isRepoCheckout -or (-not $KeepFiles)) { return }
  if (-not (Test-Path -LiteralPath (Join-Path $TargetDir 'manifest.json'))) { return }
  $keep = @{}
  $keep['version.json'] = $true
  $keep['manifest.json'] = $true
  foreach ($f in $KeepFiles) {
    $norm = ([string]$f -replace '\\', '/').TrimStart('/').ToLowerInvariant()
    if ($norm) { $keep[$norm] = $true }
  }
  $extRoot = (Resolve-Path -LiteralPath $TargetDir).Path.TrimEnd('\')
  foreach ($existingFile in Get-ChildItem -LiteralPath $extRoot -Recurse -File -Force -ErrorAction SilentlyContinue) {
    $rel = $existingFile.FullName.Substring($extRoot.Length + 1).Replace('\', '/').ToLowerInvariant()
    if (-not $keep.ContainsKey($rel)) {
      Remove-Item -LiteralPath $existingFile.FullName -Force -ErrorAction SilentlyContinue
    }
  }
  Get-ChildItem -LiteralPath $extRoot -Recurse -Directory -Force -ErrorAction SilentlyContinue |
    Sort-Object { $_.FullName.Length } -Descending |
    Where-Object { @(Get-ChildItem -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue).Count -eq 0 } |
    Remove-Item -Force -ErrorAction SilentlyContinue
}

function Update-ExtensionFiles {
  if (Test-DevCheckout) { return Update-GitCheckout }

  $work = Join-Path $env:TEMP ('blackboarder-update-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $work | Out-Null
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $zip = Join-Path $work 'main.zip'
    $sep = if ($ZipUrl -match '\?') { '&' } else { '?' }
    $freshZipUrl = "$ZipUrl$($sep)t=$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())"
    Invoke-WebRequest -UseBasicParsing -Uri $freshZipUrl -Headers @{ 'Cache-Control' = 'no-cache' } -OutFile $zip
    $unpacked = Join-Path $work 'src'
    Expand-Archive -LiteralPath $zip -DestinationPath $unpacked -Force

    $srcDist = $null
    foreach ($dir in Get-ChildItem -LiteralPath $unpacked -Directory) {
      $candidate = Join-Path $dir.FullName 'dist'
      if (Test-Path -LiteralPath (Join-Path $candidate 'manifest.json')) { $srcDist = $candidate; break }
    }
    if (-not $srcDist) { throw 'The download does not contain a built extension (dist/manifest.json).' }

    $newInfo = Read-VersionFile (Join-Path $srcDist 'version.json')
    if (-not $newInfo -or -not $newInfo.build) { throw 'The download has no version.json.' }
    $installedFile = Join-Path $ExtDir 'version.json'
    $oldInfo = Read-VersionFile $installedFile
    if ($oldInfo -and $oldInfo.build -eq $newInfo.build) {
      Remove-StaleExtensionFiles $ExtDir $newInfo.files
      return @{ ok = $true; changed = $false; build = $newInfo.build }
    }

    # Copy every file; version.json goes last so a half-finished update never looks complete
    $srcRoot = (Resolve-Path -LiteralPath $srcDist).Path.TrimEnd('\')
    foreach ($file in Get-ChildItem -LiteralPath $srcRoot -Recurse -File) {
      $rel = $file.FullName.Substring($srcRoot.Length + 1)
      if ($rel -eq 'version.json') { continue }
      $dest = Join-Path $ExtDir $rel
      $destDir = Split-Path -Parent $dest
      if (-not (Test-Path -LiteralPath $destDir)) { New-Item -ItemType Directory -Path $destDir -Force | Out-Null }
      if (Test-Path -LiteralPath $dest) {
        $sameHash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash -eq (Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash
        if ($sameHash) { continue }
      }
      try {
        Copy-Item -LiteralPath $file.FullName -Destination $dest -Force
      } catch {
        # cmd.exe holds updater\host.bat open while running as the native host; never abort over a running helper file lock
        if ($rel -notlike 'updater\*') { throw }
      }
    }

    # Remove any old/stale files in $ExtDir that are not in the new build (old hashed bundles, leftovers)
    Remove-StaleExtensionFiles $ExtDir $newInfo.files

    Copy-Item -LiteralPath (Join-Path $srcRoot 'version.json') -Destination $installedFile -Force
    return @{ ok = $true; changed = $true; build = $newInfo.build }
  } finally {
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
  }
}

# ---------------------------------------------------------------------------
# Native messaging (Chrome talks to the helper over stdin/stdout)
# ---------------------------------------------------------------------------

function Read-NativeMessage {
  $stdin = [Console]::OpenStandardInput()
  $lengthBytes = New-Object byte[] 4
  $read = 0
  while ($read -lt 4) {
    $n = $stdin.Read($lengthBytes, $read, 4 - $read)
    if ($n -le 0) { return $null }
    $read += $n
  }
  $length = [BitConverter]::ToInt32($lengthBytes, 0)
  if ($length -le 0 -or $length -gt 1MB) { return $null }
  $buffer = New-Object byte[] $length
  $read = 0
  while ($read -lt $length) {
    $n = $stdin.Read($buffer, $read, $length - $read)
    if ($n -le 0) { return $null }
    $read += $n
  }
  return [Text.Encoding]::UTF8.GetString($buffer) | ConvertFrom-Json
}

function Write-NativeMessage($message) {
  $bytes = [Text.Encoding]::UTF8.GetBytes(($message | ConvertTo-Json -Compress -Depth 4))
  $stdout = [Console]::OpenStandardOutput()
  $stdout.Write([BitConverter]::GetBytes([int]$bytes.Length), 0, 4)
  $stdout.Write($bytes, 0, $bytes.Length)
  $stdout.Flush()
}

function Invoke-NativeHost {
  $reply = $null
  try {
    $message = Read-NativeMessage
    $type = if ($message) { [string]$message.type } else { '' }
    if ($type -eq 'ping') {
      $info = Read-VersionFile (Join-Path $ExtDir 'version.json')
      $reply = @{ ok = $true; helperVersion = $HelperVersion; devCheckout = (Test-DevCheckout); build = $(if ($info) { $info.build } else { $null }) }
    } elseif ($type -eq 'update') {
      $reply = Update-ExtensionFiles
    } else {
      $reply = @{ ok = $false; error = "Unknown request '$type'" }
    }
  } catch {
    $reply = @{ ok = $false; error = $_.Exception.Message }
  }
  Write-NativeMessage $reply
}

# ---------------------------------------------------------------------------
# Registration (-Install)
# ---------------------------------------------------------------------------

# Resolve canonical NTFS segment casing & short 8.3 names so the computed extension ID matches Chromium.
function Get-CanonicalPath([string]$dir) {
  try {
    $item = Get-Item -LiteralPath ([IO.Path]::GetFullPath($dir).TrimEnd('\')) -ErrorAction Stop
    $parts = New-Object System.Collections.Generic.List[string]
    $cur = $item
    while ($cur -and $cur.Parent) {
      $parts.Add($cur.Name)
      $cur = $cur.Parent
    }
    $root = if ($cur) { $cur.FullName.ToUpperInvariant() } else { '' }
    $parts.Reverse()
    return ($root + ($parts -join '\')).TrimEnd('\')
  } catch {
    $p = [IO.Path]::GetFullPath($dir).TrimEnd('\')
    if ($p -match '^[a-z]:') { $p = $p.Substring(0, 1).ToUpperInvariant() + $p.Substring(1) }
    return $p
  }
}

# Chromium names an unpacked extension after its folder: SHA-256 of the path (UTF-16, drive letter
# upper-cased), first 16 bytes, each hex digit mapped to a-p.
function Get-UnpackedExtensionId([string]$dir) {
  $path = Get-CanonicalPath $dir
  $sha = [Security.Cryptography.SHA256]::Create()
  $hash = $sha.ComputeHash([Text.Encoding]::Unicode.GetBytes($path))
  $hex = -join ($hash[0..15] | ForEach-Object { $_.ToString('x2') })
  return -join ($hex.ToCharArray() | ForEach-Object { [char](97 + [Convert]::ToInt32([string]$_, 16)) })
}

# Also look the folder up in each browser profile, in case the browser stored the path differently
function Find-ExtensionIdsInProfiles([string]$dir) {
  $ids = @()
  $target = (Get-CanonicalPath $dir).TrimEnd('\')
  $roots = @(
    "$env:LOCALAPPDATA\Google\Chrome\User Data",
    "$env:LOCALAPPDATA\Google\Chrome Beta\User Data",
    "$env:LOCALAPPDATA\Google\Chrome Dev\User Data",
    "$env:LOCALAPPDATA\Chromium\User Data",
    "$env:LOCALAPPDATA\Microsoft\Edge\User Data",
    "$env:LOCALAPPDATA\BraveSoftware\Brave-Browser\User Data",
    "$env:LOCALAPPDATA\Vivaldi\User Data",
    "$env:APPDATA\Opera Software\Opera Stable",
    "$env:APPDATA\Opera Software\Opera GX Stable"
  )
  try { Add-Type -AssemblyName System.Web.Extensions } catch { return $ids }
  $serializer = New-Object System.Web.Script.Serialization.JavaScriptSerializer
  $serializer.MaxJsonLength = [int]::MaxValue
  foreach ($root in $roots) {
    if (-not (Test-Path -LiteralPath $root)) { continue }
    foreach ($prefs in Get-ChildItem -LiteralPath $root -Recurse -Depth 1 -File -Include 'Preferences', 'Secure Preferences' -ErrorAction SilentlyContinue) {
      try {
        $data = $serializer.DeserializeObject([IO.File]::ReadAllText($prefs.FullName))
        $settings = $data['extensions']['settings']
        foreach ($id in $settings.Keys) {
          $entryPath = [string]$settings[$id]['path']
          if ($entryPath -and ([string]::Equals($entryPath.TrimEnd('\'), $target, [StringComparison]::OrdinalIgnoreCase) -or [string]::Equals($entryPath.TrimEnd('\'), ([IO.Path]::GetFullPath($dir).TrimEnd('\')), [StringComparison]::OrdinalIgnoreCase))) { $ids += $id }
        }
      } catch {}
    }
  }
  return $ids
}

function Register-NativeHost {
  $rawId = Get-UnpackedExtensionId $ExtDir
  $rawPathUpper = ([IO.Path]::GetFullPath($ExtDir).TrimEnd('\'))
  if ($rawPathUpper -match '^[a-z]:') { $rawPathUpper = $rawPathUpper.Substring(0, 1).ToUpperInvariant() + $rawPathUpper.Substring(1) }
  $fallbackHash = [Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::Unicode.GetBytes($rawPathUpper))
  $fallbackHex = -join ($fallbackHash[0..15] | ForEach-Object { $_.ToString('x2') })
  $fallbackId = -join ($fallbackHex.ToCharArray() | ForEach-Object { [char](97 + [Convert]::ToInt32([string]$_, 16)) })
  $ids = @($rawId, $fallbackId) + @(Find-ExtensionIdsInProfiles $ExtDir) | Select-Object -Unique
  $manifestDir = Join-Path $env:LOCALAPPDATA 'Blackboarder'
  New-Item -ItemType Directory -Path $manifestDir -Force | Out-Null
  $manifestPath = Join-Path $manifestDir "$HostName.json"
  $manifest = [ordered]@{
    name = $HostName
    description = 'Blackboarder updater'
    path = (Join-Path $PSScriptRoot 'host.bat')
    type = 'stdio'
    allowed_origins = @($ids | ForEach-Object { "chrome-extension://$_/" })
  }
  [IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json -Depth 4), (New-Object Text.UTF8Encoding $false))

  foreach ($browserKey in @('Google\Chrome', 'Google\Chrome Beta', 'Google\Chrome Dev', 'Chromium', 'Microsoft\Edge', 'BraveSoftware\Brave-Browser', 'Vivaldi', 'Opera Software\Opera Stable', 'Opera Software\Opera GX Stable')) {
    $key = "HKCU:\Software\$browserKey\NativeMessagingHosts\$HostName"
    New-Item -Path $key -Force | Out-Null
    Set-Item -Path $key -Value $manifestPath
  }
  return $ids
}

function Invoke-Install {
  Write-Host '===================================================='
  Write-Host '  Blackboarder updater'
  Write-Host '===================================================='
  if (-not (Test-Path -LiteralPath (Join-Path $ExtDir 'manifest.json'))) {
    throw "Could not find the extension next to this script ($ExtDir)."
  }
  Write-Host "Extension folder: $ExtDir"
  if (Test-DevCheckout) {
    Write-Host '[1/2] This is a git clone; updating with git pull...'
  } else {
    Write-Host '[1/2] Downloading the latest version from GitHub...'
  }
  $result = Update-ExtensionFiles
  if (-not $result.ok) { Write-Host "      $($result.error)" }
  elseif ($result.changed) { Write-Host "      Updated to build $($result.build)." } else { Write-Host '      Already up to date.' }

  Write-Host '[2/2] Turning on automatic updates...'
  $ids = Register-NativeHost
  Write-Host "      Extension ID: $($ids -join ', ')"
  Write-Host ''
  Write-Host 'Done. Blackboarder now updates itself whenever a new version is pushed to GitHub.'
  Write-Host 'If this is the first time: open chrome://extensions and click the reload arrow on Blackboarder once.'
  Write-Host 'Your tasks, courses and Sync Key are kept.'
}

if ($NativeHost) {
  Invoke-NativeHost
} elseif ($Install) {
  try {
    Invoke-Install
  } catch {
    Write-Host ''
    Write-Host "[ERROR] $($_.Exception.Message)" -ForegroundColor Red
    exit 1
  }
} else {
  Write-Host 'Run update.bat in the Blackboarder folder.'
}
