$ErrorActionPreference = 'Stop'
$version = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'version.json') -Raw | ConvertFrom-Json
$repo = Split-Path -Parent $PSScriptRoot
if ((Split-Path -Leaf $repo) -ne 'pipeline') { throw 'Clone this repository into a folder named pipeline.' }
$install = Split-Path -Parent $repo
$node = (Get-Command node.exe).Source
$npm = (Get-Command npm.cmd).Source
$runtime = Join-Path $install 'runtime'
$desktopSupport = Join-Path $install 'desktop'
New-Item -ItemType Directory -Force $runtime,$desktopSupport | Out-Null
if (!(Test-Path -LiteralPath (Join-Path $runtime 'node.exe'))) { Copy-Item -LiteralPath $node -Destination $runtime }
if (!(Test-Path -LiteralPath (Join-Path $runtime 'npm'))) {
  $npmRoot = Join-Path (Split-Path -Parent $npm) 'node_modules/npm'
  if (!(Test-Path -LiteralPath $npmRoot)) { throw 'npm CLI files were not found next to npm.cmd.' }
  Copy-Item -LiteralPath $npmRoot -Destination (Join-Path $runtime 'npm') -Recurse
}
foreach ($file in 'package.json','package-lock.json') {
  $dest = Join-Path $install $file
  if (!(Test-Path -LiteralPath $dest)) { Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $dest }
}
$env:npm_config_cache = Join-Path $install 'npm-cache'
$env:electron_config_cache = Join-Path $install 'electron-cache'
& $npm --prefix $repo ci
if ($LASTEXITCODE) { throw 'Pipeline dependencies could not be installed.' }
$electron = Join-Path $install 'node_modules/electron/dist/electron.exe'
if (!(Test-Path -LiteralPath $electron)) {
  & $npm --prefix $install ci
  if ($LASTEXITCODE) { throw 'Electron dependencies could not be installed.' }
  & $node (Join-Path $install 'node_modules/electron/install.js')
  if ($LASTEXITCODE -or !(Test-Path -LiteralPath $electron)) { throw 'Electron could not be installed.' }
}
$launcher = Join-Path $desktopSupport 'main.cjs'
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'launcher.cjs') -Destination $launcher
foreach ($mode in 'START','STOP','UPDATE') {
  $flag = if ($mode -eq 'START') { '' } else { ' --'+$mode.ToLowerInvariant() }
  @('@echo off',('start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0desktop\main.cjs"'+$flag)) |
    Set-Content -LiteralPath (Join-Path $install "$mode.cmd") -Encoding ascii
}
$shortcutName = if ($version.version -match '-beta\.') { $version.title } else { 'N30BUILD3R' }
$link = Join-Path ([Environment]::GetFolderPath('Desktop')) ($shortcutName + '.lnk')
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
$shortcut.TargetPath = $electron
$shortcut.Arguments = '"'+$launcher+'"'
$shortcut.WorkingDirectory = $install
$shortcut.Description = $version.title + ' (NeoBuilder)'
$icon = Join-Path $desktopSupport 'N30.ico'
if (Test-Path -LiteralPath $icon) { $shortcut.IconLocation = $icon+',0' }
$shortcut.Save()
