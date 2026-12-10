param(
  [Parameter(Mandatory = $true)][int]$ProcesoId,
  [Parameter(Mandatory = $true)][string]$Exe,
  [string]$Argumentos = "",
  [string]$Directorio = "",
  [Parameter(Mandatory = $true)][string]$Datos,
  [int]$MaxReinicios = 5,
  [int]$VentanaMinutos = 10
)

# Guardian: vive fuera de la app, espera a que el proceso vigilado desaparezca y
# lo relanza si no fue un cierre limpio. Se lanza desacoplado desde main.js, y
# cada nueva instancia de la app arranca su propio guardian, asi que nunca hay
# mas de uno trabajando.

$ErrorActionPreference = 'SilentlyContinue'
$marca = Join-Path $Datos 'salida-limpia'
$registro = Join-Path $Datos 'reinicios.txt'
$log = Join-Path $Datos 'guardian.log'

function Anotar {
  param([string]$texto)
  try {
    "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $texto" | Add-Content -LiteralPath $log -Encoding utf8
  } catch { }
}

Anotar "vigilando el proceso $ProcesoId"

while ($true) {
  if (-not (Get-Process -Id $ProcesoId -ErrorAction SilentlyContinue)) { break }
  Start-Sleep -Seconds 2
}

if (Test-Path -LiteralPath $marca) {
  Anotar "salida limpia, no se relanza"
  exit 0
}

# Freno: si se cae cinco veces en diez minutos, algo va mal de verdad y
# relanzarlo en bucle solo calentaria el portatil.
$ahora = Get-Date
$historico = @()
if (Test-Path -LiteralPath $registro) {
  $historico = @(Get-Content -LiteralPath $registro | Where-Object { $_.Trim() })
}

$recientes = @()
foreach ($linea in $historico) {
  $fecha = [datetime]::MinValue
  if ([datetime]::TryParse($linea, [ref]$fecha)) {
    if (($ahora - $fecha).TotalMinutes -lt $VentanaMinutos) { $recientes += $fecha }
  }
}

if ($recientes.Count -ge $MaxReinicios) {
  Anotar "demasiados reinicios en $VentanaMinutos minutos, no se relanza"
  exit 0
}

$recientes += $ahora
($recientes | ForEach-Object { $_.ToString('o') }) | Set-Content -LiteralPath $registro -Encoding utf8

# La marca se borra antes de relanzar: el cierre limpio solo vale para esta
# instancia, y la siguiente tiene que volver a ganarse el derecho a caerse.
Remove-Item -LiteralPath $marca -Force

try {
  if ($Directorio) {
    Start-Process -FilePath $Exe -ArgumentList $Argumentos -WorkingDirectory $Directorio | Out-Null
  } else {
    Start-Process -FilePath $Exe -ArgumentList $Argumentos | Out-Null
  }
  Anotar "relanzado"
} catch {
  Anotar "no se pudo relanzar: $_"
  exit 1
}
