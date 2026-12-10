using System;
using System.Collections.Concurrent;
using System.Runtime.InteropServices;

// Toda la parte nativa del helper. Vive en un proceso PowerShell que se queda
// escuchando: aqui no hay ciclos ni hilos propios, solo llamadas del sistema.
public class MouseEvent
{
    public bool Down;
    public int X;
    public int Y;
    public bool Injected;
}

public static class Native
{
    const int WH_MOUSE_LL = 14;
    const int WM_LBUTTONDOWN = 0x0201;
    const int WM_LBUTTONUP = 0x0202;
    const int GA_ROOT = 2;

    public delegate IntPtr HookProc(int nCode, IntPtr wParam, IntPtr lParam);

    static HookProc _proc = Callback;
    static IntPtr _hook = IntPtr.Zero;

    // El hook solo encola. Si hiciera trabajo pesado aqui, Windows retrasaria
    // el raton de todo el sistema hasta que terminemos.
    public static readonly ConcurrentQueue<MouseEvent> Events = new ConcurrentQueue<MouseEvent>();

    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X; public int Y; }

    [StructLayout(LayoutKind.Sequential)]
    public struct MSLLHOOKSTRUCT
    {
        public POINT pt;
        public uint mouseData;
        public uint flags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left, Top, Right, Bottom; }

    [DllImport("user32.dll", SetLastError = true)]
    static extern IntPtr SetWindowsHookEx(int idHook, HookProc lpfn, IntPtr hMod, uint dwThreadId);

    [DllImport("user32.dll")]
    static extern bool UnhookWindowsHookEx(IntPtr hhk);

    [DllImport("user32.dll")]
    static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    static extern IntPtr WindowFromPoint(POINT p);

    [DllImport("user32.dll")]
    static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);

    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);

    [DllImport("user32.dll")]
    static extern bool GetClientRect(IntPtr hWnd, out RECT r);

    [DllImport("user32.dll")]
    static extern bool ClientToScreen(IntPtr hWnd, ref POINT p);

    [DllImport("user32.dll")]
    static extern short GetAsyncKeyState(int vKey);

    [DllImport("user32.dll")]
    static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

    [DllImport("user32.dll")]
    static extern bool SetProcessDpiAwarenessContext(IntPtr value);

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    // Cambia cada vez que alguien escribe en el portapapeles, aunque el texto
    // sea identico al anterior. Es la unica forma fiable de saber si el Ctrl+C
    // ha copiado algo.
    [DllImport("user32.dll")]
    public static extern uint GetClipboardSequenceNumber();

    // Sin esto, PowerShell recibe coordenadas escaladas y los rectangulos de UIA
    // no coinciden con los pixeles reales cuando la pantalla no esta al 100%.
    public static bool MakeDpiAware()
    {
        return SetProcessDpiAwarenessContext(new IntPtr(-4)); // PER_MONITOR_AWARE_V2
    }

    public static bool Install()
    {
        _hook = SetWindowsHookEx(WH_MOUSE_LL, _proc, IntPtr.Zero, 0);
        return _hook != IntPtr.Zero;
    }

    public static void Uninstall()
    {
        if (_hook != IntPtr.Zero)
        {
            UnhookWindowsHookEx(_hook);
            _hook = IntPtr.Zero;
        }
    }

    static IntPtr Callback(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (nCode >= 0)
        {
            int msg = wParam.ToInt32();
            if (msg == WM_LBUTTONDOWN || msg == WM_LBUTTONUP)
            {
                MSLLHOOKSTRUCT s = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(MSLLHOOKSTRUCT));
                Events.Enqueue(new MouseEvent
                {
                    Down = msg == WM_LBUTTONDOWN,
                    X = s.pt.X,
                    Y = s.pt.Y,
                    Injected = (s.flags & 1) != 0
                });
            }
        }
        return CallNextHookEx(_hook, nCode, wParam, lParam);
    }

    public static bool KeyDown(int vk)
    {
        return (GetAsyncKeyState(vk) & 0x8000) != 0;
    }

    // Ctrl+C por keybd_event. Se envia al proceso en primer plano, que es el que
    // tiene la seleccion, porque el helper nunca roba el foco. La pausa entre
    // la tecla modificadora y la tecla evita que algunos controles WinForms se
    // coman la combinacion.
    public static void SendCtrlC()
    {
        keybd_event(0x11, 0, 0, UIntPtr.Zero);
        System.Threading.Thread.Sleep(8);
        keybd_event(0x43, 0, 0, UIntPtr.Zero);
        System.Threading.Thread.Sleep(8);
        keybd_event(0x43, 0, 2, UIntPtr.Zero);
        keybd_event(0x11, 0, 2, UIntPtr.Zero);
    }

    public static IntPtr RootWindowAt(int x, int y)
    {
        POINT p = new POINT { X = x, Y = y };
        IntPtr child = WindowFromPoint(p);
        if (child == IntPtr.Zero) return IntPtr.Zero;
        IntPtr root = GetAncestor(child, GA_ROOT);
        return root == IntPtr.Zero ? child : root;
    }

    public static uint PidOfWindow(IntPtr hwnd)
    {
        uint pid;
        GetWindowThreadProcessId(hwnd, out pid);
        return pid;
    }

    // Sirve para descartar el arrastre de una ventana por su barra de titulo:
    // si el punto cae fuera del area cliente, no era una seleccion de texto.
    public static bool PointInClientArea(IntPtr hwnd, int x, int y)
    {
        RECT r;
        if (!GetClientRect(hwnd, out r)) return true;
        POINT origin = new POINT { X = 0, Y = 0 };
        if (!ClientToScreen(hwnd, ref origin)) return true;
        return x >= origin.X && x < origin.X + r.Right && y >= origin.Y && y < origin.Y + r.Bottom;
    }
}
