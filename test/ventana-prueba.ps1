param(
  [string]$Texto = "Pregunta de prueba: cuanto es 2+2? A) 3 B) 4 C) 5",
  [int]$X = 240,
  [int]$Y = 240,
  [int]$Ancho = 560,
  [int]$Alto = 220
)

# Ventana desechable para las pruebas de captura. Existe para que el raton
# simulado siempre caiga sobre una ventana nuestra y nunca sobre otra app.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

# Sin esto, PointToScreen devuelve coordenadas escaladas y el clic simulado
# caeria en otro sitio cuando la pantalla no esta al 100%.
Add-Type @'
using System;
using System.Runtime.InteropServices;
public class DpiVentana {
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr despues, int x, int y, int cx, int cy, uint flags);
  public static bool Activar() { return SetProcessDpiAwarenessContext(new IntPtr(-4)); }
  public static void AlFrente(IntPtr h) {
    SetWindowPos(h, new IntPtr(-1), 0, 0, 0, 0, 0x0001 | 0x0002); // HWND_TOPMOST sin mover ni redimensionar
  }
}
'@
[void][DpiVentana]::Activar()

$form = New-Object System.Windows.Forms.Form
$form.Text = 'prueba respuesta-rapida'
$form.StartPosition = 'Manual'
$form.Location = New-Object System.Drawing.Point($X, $Y)
$form.Size = New-Object System.Drawing.Size($Ancho, $Alto)
$form.TopMost = $true
$form.ShowInTaskbar = $false

# Tiene que ser de solo lectura: si fuera editable, el filtro del helper lo
# descartaria a proposito (seleccionar una palabra mientras escribes no debe
# disparar una respuesta).
$caja = New-Object System.Windows.Forms.TextBox
$caja.Dock = 'Fill'
$caja.BorderStyle = 'None'
$caja.Multiline = $true
$caja.ReadOnly = $true
$caja.WordWrap = $true
$caja.BackColor = [System.Drawing.Color]::White
$caja.Font = New-Object System.Drawing.Font('Segoe UI', 14)
$caja.Text = $Texto
$form.Controls.Add($caja)

$form.Add_Shown({
  $form.Activate()
  [DpiVentana]::AlFrente($form.Handle)
  $origen = $caja.PointToScreen([System.Drawing.Point]::new(0, 0))
  [Console]::Out.WriteLine("hwnd=$($form.Handle.ToInt64())")
  [Console]::Out.WriteLine("caja_x=$($origen.X)")
  [Console]::Out.WriteLine("caja_y=$($origen.Y)")
  [Console]::Out.WriteLine("caja_w=$($caja.ClientSize.Width)")
  [Console]::Out.WriteLine("caja_h=$($caja.ClientSize.Height)")
  [Console]::Out.Flush()
})

[System.Windows.Forms.Application]::Run($form)
