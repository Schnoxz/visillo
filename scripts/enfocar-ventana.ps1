param([Parameter(Mandatory = $true)][long]$Hwnd)

# Trae una ventana al primer plano. Windows no deja hacerlo desde otro proceso,
# asi que si falla se da un clic dentro de su area cliente. Antes se comprueba
# que el punto pertenece a esa ventana para no pulsar en otra cosa.
$ErrorActionPreference = 'Stop'

Add-Type @'
using System;
using System.Runtime.InteropServices;
public class Foco {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(P p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out R r);
  [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref P p);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int dx, int dy, uint d, UIntPtr e);
  [StructLayout(LayoutKind.Sequential)] public struct P { public int x; public int y; }
  [StructLayout(LayoutKind.Sequential)] public struct R { public int l; public int t; public int r; public int b; }

  public static IntPtr Raiz(int x, int y) {
    P p = new P(); p.x = x; p.y = y;
    IntPtr h = WindowFromPoint(p);
    if (h == IntPtr.Zero) return IntPtr.Zero;
    IntPtr raiz = GetAncestor(h, 2);
    return raiz == IntPtr.Zero ? h : raiz;
  }
}
'@

$objetivo = [IntPtr]$Hwnd
[void][Foco]::SetForegroundWindow($objetivo)
Start-Sleep -Milliseconds 400

if ([Foco]::GetForegroundWindow() -eq $objetivo) {
  Write-Host 'ok'
  exit 0
}

$r = New-Object Foco+R
[void][Foco]::GetClientRect($objetivo, [ref]$r)
$centro = New-Object Foco+P
$centro.x = [int]($r.r / 2)
$centro.y = [int]($r.b / 2)
[void][Foco]::ClientToScreen($objetivo, [ref]$centro)

if ([Foco]::Raiz($centro.x, $centro.y) -ne $objetivo) {
  Write-Host "error=la ventana no esta visible en $($centro.x),$($centro.y)"
  exit 1
}

[void][Foco]::SetCursorPos($centro.x, $centro.y)
Start-Sleep -Milliseconds 80
[Foco]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
[Foco]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 400

if ([Foco]::GetForegroundWindow() -eq $objetivo) {
  Write-Host 'ok'
  exit 0
}

Write-Host 'error=no se pudo poner al frente'
exit 1
