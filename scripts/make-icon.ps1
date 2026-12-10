# Genera el icono de la app (256x256) y la version pequena para la bandeja.
# Se dibuja con System.Drawing para no depender de ningun archivo externo.
# Uso: pwsh -NoProfile -File scripts\make-icon.ps1

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$raiz = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$destino = Join-Path $raiz 'build'
New-Item -ItemType Directory -Path $destino -Force | Out-Null

function New-Redondeado {
  param([single]$x, [single]$y, [single]$ancho, [single]$alto, [single]$radio)
  $ruta = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $radio * 2
  $ruta.AddArc($x, $y, $d, $d, 180, 90)
  $ruta.AddArc($x + $ancho - $d, $y, $d, $d, 270, 90)
  $ruta.AddArc($x + $ancho - $d, $y + $alto - $d, $d, $d, 0, 90)
  $ruta.AddArc($x, $y + $alto - $d, $d, $d, 90, 90)
  $ruta.CloseFigure()
  return $ruta
}

function New-Icono {
  param([int]$lado, [string]$archivo)

  $bmp = [System.Drawing.Bitmap]::new($lado, $lado)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)

  $escala = $lado / 256.0
  $margen = 10 * $escala
  $fondo = New-Redondeado $margen $margen ($lado - $margen * 2) ($lado - $margen * 2) (54 * $escala)
  $pincelFondo = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 26, 26, 30))
  $g.FillPath($pincelFondo, $fondo)

  # Tres lineas de texto; la del medio va resaltada, que es lo que hace la app.
  $lineas = @(
    @{ y = 78; ancho = 150; color = @(110, 110, 122) },
    @{ y = 116; ancho = 108; color = @(255, 206, 64) },
    @{ y = 154; ancho = 130; color = @(110, 110, 122) }
  )

  foreach ($linea in $lineas) {
    $color = $linea.color
    $pincel = [System.Drawing.SolidBrush]::new(
      [System.Drawing.Color]::FromArgb(255, $color[0], $color[1], $color[2])
    )
    $barra = New-Redondeado (44 * $escala) ($linea.y * $escala) ($linea.ancho * $escala) (14 * $escala) (7 * $escala)
    $g.FillPath($pincel, $barra)
    $pincel.Dispose()
    $barra.Dispose()
  }

  $g.Dispose()
  $bmp.Save($archivo, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}

New-Icono -lado 256 -archivo (Join-Path $destino 'icon.png')
New-Icono -lado 32 -archivo (Join-Path $destino 'icon-32.png')
New-Icono -lado 16 -archivo (Join-Path $destino 'icon-16.png')

# Copia pequena dentro de src para que viaje con la app empaquetada
$assets = Join-Path $raiz 'src\assets'
New-Item -ItemType Directory -Path $assets -Force | Out-Null
New-Icono -lado 32 -archivo (Join-Path $assets 'tray-32.png')
New-Icono -lado 16 -archivo (Join-Path $assets 'tray-16.png')

Write-Host "Iconos generados en $destino y $assets"
Get-ChildItem $destino -Filter '*.png' | ForEach-Object { "  $($_.Name) ($($_.Length) bytes)" }
