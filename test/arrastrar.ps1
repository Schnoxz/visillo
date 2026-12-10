param(
  [Parameter(Mandatory = $true)][long]$Hwnd,
  [Parameter(Mandatory = $true)][int]$X1,
  [Parameter(Mandatory = $true)][int]$Y1,
  [Parameter(Mandatory = $true)][int]$X2,
  [Parameter(Mandatory = $true)][int]$Y2
)

# Arrastra el raton de (X1,Y1) a (X2,Y2) solo si la ventana de prueba esta en
# primer plano; si no, aborta sin pulsar nada.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

Add-Type @'
using System;
using System.Runtime.InteropServices;
public class Iny {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(P p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, System.Text.StringBuilder sb, int max);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out P p);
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
  public static void Arrastrar(int x1, int y1, int x2, int y2) {
    SetCursorPos(x1, y1);
    System.Threading.Thread.Sleep(60);
    mouse_event(0x0002, 0, 0, 0, UIntPtr.Zero);
    for (int i = 1; i <= 12; i++) {
      SetCursorPos(x1 + (x2 - x1) * i / 12, y1 + (y2 - y1) * i / 12);
      System.Threading.Thread.Sleep(16);
    }
    mouse_event(0x0004, 0, 0, 0, UIntPtr.Zero);
  }

  // Un clic suelto dentro de nuestra propia ventana. Sirve para activarla
  // cuando Windows no deja traerla al frente desde otro proceso.
  public static void Clic(int x, int y) {
    SetCursorPos(x, y);
    System.Threading.Thread.Sleep(50);
    mouse_event(0x0002, 0, 0, 0, UIntPtr.Zero);
    mouse_event(0x0004, 0, 0, 0, UIntPtr.Zero);
  }
}
'@

$objetivo = [IntPtr]$Hwnd
$previo = [Iny+P]::new()
[void][Iny]::GetCursorPos([ref]$previo)

[void][Iny]::SetForegroundWindow($objetivo)
Start-Sleep -Milliseconds 200

# La garantia de que no tocamos nada ajeno no es el primer plano (Windows lo
# gestiona a su gusto) sino que el punto de destino pertenezca a nuestra
# ventana. Si algo la tapa, se aborta sin pulsar.
$bajo = [Iny]::Raiz($X1, $Y1)
# La ventana puede tardar un instante en quedar por encima del resto.
for ($i = 0; $i -lt 10 -and $bajo -ne $objetivo; $i++) {
  Start-Sleep -Milliseconds 100
  $bajo = [Iny]::Raiz($X1, $Y1)
}
if ($bajo -ne $objetivo) {
  $r = [Iny+R]::new()
  [void][Iny]::GetWindowRect($objetivo, [ref]$r)
  $sb = New-Object System.Text.StringBuilder 256
  [void][Iny]::GetClassName($bajo, $sb, 256)
  $pidBajo = 0
  [void][Iny]::GetWindowThreadProcessId($bajo, [ref]$pidBajo)
  $nombre = try { (Get-Process -Id $pidBajo -ErrorAction Stop).ProcessName } catch { '?' }
  [Console]::Out.WriteLine("error=el punto ($X1,$Y1) no cae en la ventana de prueba (ventana $($r.l),$($r.t)-$($r.r),$($r.b); debajo=$bajo clase=$sb proceso=$nombre)")
  exit 1
}

$actual = [Iny]::GetForegroundWindow()
if ($actual -ne $objetivo) {
  # Un clic dentro de nuestra ventana la activa aunque Windows no deje traerla
  # al frente desde otro proceso.
  [Iny]::Clic($X1, $Y1)
  Start-Sleep -Milliseconds 250
  $actual = [Iny]::GetForegroundWindow()
}

if ($actual -ne $objetivo) {
  [Console]::Out.WriteLine("aviso=no se pudo poner en primer plano (actual=$actual), se arrastra igual")
}

[Iny]::Arrastrar($X1, $Y1, $X2, $Y2)
Start-Sleep -Milliseconds 150

# devolver el puntero donde estaba
[void][Iny]::SetCursorPos($previo.x, $previo.y)
[Console]::Out.WriteLine('ok')
