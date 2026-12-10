# Extrae a mano el binario de Electron.
#
# En este equipo el postinstall de electron deja el zip descargado pero solo
# escribe la carpeta "locales" dentro de node_modules\electron\dist. Con este
# script se descomprime desde la cache de npm y se deja listo para ejecutar.
# Uso:  pwsh -NoProfile -File scripts\fix-electron.ps1 [-Force]

param([switch]$Force)

$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$paquete = Join-Path $raiz 'node_modules\electron\package.json'
$destino = Join-Path $raiz 'node_modules\electron\dist'

if (-not (Test-Path $paquete)) {
  throw "No esta instalado electron. Ejecuta primero: npm install"
}

$version = (Get-Content -LiteralPath $paquete -Raw | ConvertFrom-Json).version
$exe = Join-Path $destino 'electron.exe'

if ((Test-Path $exe) -and -not $Force) {
  Write-Host "Electron ya esta extraido ($version). Usa -Force para repetir."
  exit 0
}

$zip = Get-ChildItem "$env:LOCALAPPDATA\electron\Cache" -Recurse -Filter "electron-v$version-win32-x64.zip" -ErrorAction SilentlyContinue |
  Select-Object -First 1

if (-not $zip) {
  throw "No hay zip en la cache para la version $version. Ejecuta: npx electron --version y vuelve a intentarlo."
}

Write-Host "Extrayendo $($zip.Name) ($([math]::Round($zip.Length / 1MB)) MB)..."

if (Test-Path $destino) { Remove-Item -Recurse -Force $destino }
New-Item -ItemType Directory -Path $destino -Force | Out-Null

Add-Type -AssemblyName System.IO.Compression.FileSystem
[void][System.IO.Compression.ZipFile]::ExtractToDirectory($zip.FullName, $destino)
Set-Content -Path (Join-Path $raiz 'node_modules\electron\path.txt') -Value 'electron.exe' -NoNewline -Encoding ascii

if (-not (Test-Path $exe)) { throw "La extraccion termino pero no aparece electron.exe" }
Write-Host "Listo: $exe"
