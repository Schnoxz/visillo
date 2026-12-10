# Comprueba que el icono de la app existe en la bandeja del sistema buscando su
# nombre accesible (el tooltip) entre los botones de la barra.
# Uso: pwsh -NoProfile -File scripts\comprobar-bandeja.ps1
param([string]$Nombre = "Respuesta")

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

$AE = [System.Windows.Automation.AutomationElement]
$condBoton = New-Object System.Windows.Automation.PropertyCondition($AE::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)

$escritorio = $AE::RootElement
$botones = $escritorio.FindAll([System.Windows.Automation.TreeScope]::Descendants, $condBoton)

$encontrados = @()
foreach ($b in $botones) {
  if ($b.Current.Name -and $b.Current.Name -like "*$Nombre*") {
    $encontrados += $b.Current.Name
  }
}

if ($encontrados.Count -gt 0) {
  "encontrado: $($encontrados -join ' | ')"
  exit 0
}

"no encontrado (botones revisados: $($botones.Count))"
exit 1
