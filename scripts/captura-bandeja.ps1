# Captura la esquina inferior derecha de la pantalla, que es donde vive la
# bandeja del sistema, para comprobar que el icono aparece.
# Uso: pwsh -NoProfile -File scripts\captura-bandeja.ps1 [-Salida ruta.png]

param([string]$Salida = "")

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

if (-not $Salida) {
  $Salida = Join-Path $env:TEMP "respuesta-rapida\bandeja.png"
}
New-Item -ItemType Directory -Path (Split-Path -Parent $Salida) -Force | Out-Null

$pantalla = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$ancho = 520
$alto = 60
$x = $pantalla.Right - $ancho
$y = $pantalla.Bottom - $alto

$bmp = New-Object System.Drawing.Bitmap($ancho, $alto)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($x, $y, 0, 0, (New-Object System.Drawing.Size($ancho, $alto)))
$g.Dispose()
$bmp.Save($Salida, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()

Write-Host "captura en $Salida"
