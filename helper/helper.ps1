param(
  [Parameter(Mandatory = $true)][string]$ConfigPath,
  [int]$ParentPid = 0
)

# Helper de captura. Vive mientras viva la app, escucha el raton de todo el
# sistema y manda por stdout una linea JSON por cada seleccion que merezca
# respuesta. Node no le envia ordenes salvo para localizar el texto de la
# respuesta dentro de la seleccion.

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName WindowsBase
Add-Type -Path (Join-Path $scriptDir 'Native.cs')

[void][Native]::MakeDpiAware()

$AE = [System.Windows.Automation.AutomationElement]
$TP = [System.Windows.Automation.TextPattern]
$VP = [System.Windows.Automation.ValuePattern]
$WALKER = [System.Windows.Automation.TreeWalker]::ControlViewWalker

$cfg = Get-Content -LiteralPath $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json

function Send-Event {
  param([hashtable]$Payload)
  [Console]::Out.WriteLine(($Payload | ConvertTo-Json -Compress -Depth 8))
  [Console]::Out.Flush()
}

$script:procCache = @{}
function Get-ProcessName {
  param([IntPtr]$Hwnd)
  if ($Hwnd -eq [IntPtr]::Zero) { return '' }
  $key = $Hwnd.ToInt64()
  if ($script:procCache.ContainsKey($key)) { return $script:procCache[$key] }
  $procId = [Native]::PidOfWindow($Hwnd)
  $name = ''
  try {
    $p = Get-Process -Id $procId -ErrorAction Stop
    $name = "$($p.ProcessName).exe"
  } catch { }
  $script:procCache[$key] = $name
  return $name
}

# Devuelve un objeto con Texto, Rects y Editable, o $null si no hay seleccion.
# Camina hacia arriba desde el punto porque en Chromium el elemento bajo el
# cursor suele ser un nodo de texto y el TextPattern esta en el Document.
function Get-UiaSelection {
  param([int]$X, [int]$Y)

  $point = New-Object System.Windows.Point($X, $Y)
  $el = $null
  try { $el = $AE::FromPoint($point) } catch { return $null }
  if ($null -eq $el) { return $null }

  $cur = $el
  $depth = 0
  $textPattern = $null
  while ($null -ne $cur -and $depth -lt 12) {
    $obj = $null
    if ($cur.TryGetCurrentPattern($TP::Pattern, [ref]$obj)) { $textPattern = $obj; break }
    $cur = $WALKER.GetParent($cur)
    $depth++
  }
  if ($null -eq $textPattern) { return $null }

  # Si el documento es editable, el usuario esta escribiendo: seleccionar una
  # palabra para ponerla en negrita no debe disparar nada.
  $editable = $false
  $vpObj = $null
  try {
    if ($cur.TryGetCurrentPattern($VP::Pattern, [ref]$vpObj)) {
      $editable = -not ([System.Windows.Automation.ValuePattern]$vpObj).Current.IsReadOnly
    } elseif ($cur.Current.ControlType -eq [System.Windows.Automation.ControlType]::Edit) {
      $editable = $true
    }
  } catch { }

  $ranges = $null
  try { $ranges = $textPattern.GetSelection() } catch { return $null }
  if ($null -eq $ranges -or $ranges.Count -eq 0) { return @{ Text = ''; Rects = @(); Editable = $editable; Range = $null } }

  $range = $ranges[0]
  $text = ''
  try { $text = $range.GetText(4000) } catch { $text = '' }

  $rects = @()
  $errorRects = ''
  try {
    $flat = $range.GetBoundingRectangles()
    for ($i = 0; $i + 3 -lt $flat.Count; $i += 4) {
      if ($flat[$i + 2] -le 0 -or $flat[$i + 3] -le 0) { continue }
      $rects += , @([int]$flat[$i], [int]$flat[$i + 1], [int]$flat[$i + 2], [int]$flat[$i + 3])
      if ($rects.Count -ge 400) { break }
    }
  } catch { $errorRects = "$_" }

  if ($cfg.debug) {
    Send-Event @{ t = 'dbg'; paso = 'rects'; n = $rects.Count; err = $errorRects; tipo = "$($cur.Current.ControlType.ProgrammaticName)" }
  }

  return @{ Text = $text; Rects = $rects; Editable = $editable; Range = $range }
}

# Alternativa universal: Ctrl+C al proceso en primer plano. Se guarda el texto
# anterior y se restaura despues para no dejar la seleccion en el portapapeles.
function Get-ClipboardSelection {
  $prev = $null
  $errorPrevio = ''
  try { $prev = Get-Clipboard -Raw -ErrorAction Stop } catch { $prev = $null; $errorPrevio = "$_" }
  if ($cfg.debug) {
    Send-Event @{ t = 'dbg'; paso = 'clip-prev'; ok = ($null -ne $prev); largo = if ($null -ne $prev) { $prev.Length } else { -1 }; msg = $errorPrevio }
  }

  # Se compara el numero de secuencia, no el contenido: si el usuario vuelve a
  # seleccionar exactamente el mismo texto, el texto no cambia pero la secuencia
  # si, y antes se perdia esa seleccion.
  $secuenciaPrevia = [Native]::GetClipboardSequenceNumber()
  [Native]::SendCtrlC()

  $cambiado = $false
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while ($sw.ElapsedMilliseconds -lt 400) {
    Start-Sleep -Milliseconds 20
    if ([Native]::GetClipboardSequenceNumber() -ne $secuenciaPrevia) { $cambiado = $true; break }
  }

  # Si el portapapeles no cambia, el usuario no tenia nada seleccionado: se
  # deja pasar en silencio en vez de responder sobre lo que hubiera antes.
  if (-not $cambiado) {
    if ($cfg.debug) { Send-Event @{ t = 'dbg'; paso = 'clip-now'; ok = $false; ms = $sw.ElapsedMilliseconds } }
    return $null
  }

  $now = $null
  try { $now = Get-Clipboard -Raw -ErrorAction Stop } catch { $now = $null }
  if ($cfg.debug) {
    Send-Event @{ t = 'dbg'; paso = 'clip-now'; ok = ($null -ne $now); largo = if ($null -ne $now) { $now.Length } else { -1 }; ms = $sw.ElapsedMilliseconds }
  }

  if ($null -ne $prev) {
    try { Set-Clipboard -Value $prev -ErrorAction Stop } catch { }
  } else {
    try { Set-Clipboard -Value '' -ErrorAction Stop } catch { }
  }
  return $now
}

function Capture-Selection {
  param([int]$X, [int]$Y, [int]$InicioX = -1, [int]$InicioY = -1)

  $hwnd = [Native]::RootWindowAt($X, $Y)
  $procName = Get-ProcessName $hwnd
  if ($procName -and ($cfg.ignoreProcesses -contains $procName)) { return $null }
  if ($hwnd -ne [IntPtr]::Zero -and -not [Native]::PointInClientArea($hwnd, $X, $Y)) { return $null }

  $script:lastRange = $null
  $uia = $null
  if ($cfg.captureSource -ne 'clipboard') {
    $uia = Get-UiaSelection -X $X -Y $Y
    if ($uia) {
      if ($uia.Editable) { return $null }
      $texto = "$($uia.Text)".Trim()
      if ($texto.Length -gt 0) {
        $script:lastRange = $uia.Range
        return @{
          t       = 'sel'
          text    = $texto
          rects   = $uia.Rects
          source  = 'uia'
          point   = @{ x = $X; y = $Y }
          inicio  = @{ x = $InicioX; y = $InicioY }
          process = $procName
        }
      }
    }
    if ($cfg.captureSource -eq 'uia') { return $null }
  }

  # No se inyecta teclado en consolas: Ctrl+C ahi mata el proceso que corre.
  $texto = Get-ClipboardSelection
  if ($null -eq $texto) { return $null }
  $texto = "$texto".Trim()
  if ($texto.Length -eq 0) { return $null }

  return @{
    t       = 'sel'
    text    = $texto
    rects   = @()
    source  = 'clipboard'
    point   = @{ x = $X; y = $Y }
    inicio  = @{ x = $InicioX; y = $InicioY }
    process = $procName
  }
}

function Find-InLastRange {
  param([string]$Needle)
  if ($null -eq $script:lastRange) { return $null }

  $base = $Needle.Trim().Trim('"', "'", [char]0x201C, [char]0x201D)
  if ($base.Length -eq 0) { return $null }

  # El modelo devuelve la opcion con su letra ("B) count()"), pero en el texto
  # original la letra suele ir aparte ("B. count()"), asi que ademas del texto
  # literal se prueba sin la letra y con trozos largos.
  $candidatos = New-Object System.Collections.Generic.List[string]
  $candidatos.Add($base)

  $sinLetra = ($base -replace '^\s*[A-Za-z][\)\.\:\-]\s*', '').Trim()
  if ($sinLetra.Length -ge 3 -and $sinLetra -ne $base) { $candidatos.Add($sinLetra) }

  foreach ($trozo in ($sinLetra -split '[,;\(\)]')) {
    $limpio = $trozo.Trim()
    if ($limpio.Length -ge 8 -and -not $candidatos.Contains($limpio)) { $candidatos.Add($limpio) }
    if ($candidatos.Count -ge 4) { break }
  }

  foreach ($texto in $candidatos) {
    $range = $null
    try { $range = $script:lastRange.FindText($texto, $false, $false) } catch { $range = $null }
    if ($null -eq $range) { continue }

    $rects = @()
    try {
      $flat = $range.GetBoundingRectangles()
      for ($i = 0; $i + 3 -lt $flat.Count; $i += 4) {
        if ($flat[$i + 2] -le 0 -or $flat[$i + 3] -le 0) { continue }
        $rects += , @([int]$flat[$i], [int]$flat[$i + 1], [int]$flat[$i + 2], [int]$flat[$i + 3])
      }
    } catch { }

    if ($rects.Count -gt 0) { return $rects }
  }

  return $null
}

# ---------------------------------------------------------------- arranque

if (-not [Native]::Install()) {
  Send-Event @{ t = 'err'; msg = 'no se pudo instalar el hook del raton' }
  exit 1
}

$queue = [System.Collections.Concurrent.ConcurrentQueue[string]]::new()
$reader = Start-ThreadJob -ArgumentList $queue -ScriptBlock {
  param($q)
  while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { $q.Enqueue('__eof__'); break }
    $q.Enqueue($line)
  }
}

Send-Event @{ t = 'ready'; pid = $PID }

# Si la app muere de golpe (fin de tarea, cierre forzado), el pipe de stdin no
# siempre se cierra y este proceso se quedaria vivo para siempre.
if ($ParentPid -le 0) {
  try {
    $ParentPid = (Get-CimInstance Win32_Process -Filter "ProcessId = $PID").ParentProcessId
  } catch { $ParentPid = 0 }
}
$vigia = [Diagnostics.Stopwatch]::StartNew()

$down = $null
$pending = $null
$stop = $false
$pausado = $false
$clickCount = 0
$lastDownAt = [datetime]::MinValue
$lastDownX = -9999
$lastDownY = -9999
$script:lastRange = $null

try {
  while ($true) {
    [System.Windows.Forms.Application]::DoEvents()

    # ---- raton
    $ev = $null
    while ([Native]::Events.TryDequeue([ref]$ev)) {
      if ($ev.Injected -and $cfg.ignoreInjected) { continue }

      if ($ev.Down) {
        Send-Event @{ t = 'press' }

        $rapido = ([datetime]::Now - $lastDownAt).TotalMilliseconds -lt 500
        $cerca = [math]::Abs($ev.X - $lastDownX) -le 4 -and [math]::Abs($ev.Y - $lastDownY) -le 4
        if ($rapido -and $cerca) { $clickCount++ } else { $clickCount = 1 }
        $lastDownAt = [datetime]::Now
        $lastDownX = $ev.X
        $lastDownY = $ev.Y
        $down = $ev
        continue
      }

      if ($null -eq $down) { continue }
      $inicio = $down
      $down = $null

      $dist = [math]::Sqrt([math]::Pow($ev.X - $inicio.X, 2) + [math]::Pow($ev.Y - $inicio.Y, 2))
      $esArrastre = $dist -ge $cfg.minDragPx
      $esDobleClic = (-not $esArrastre) -and $clickCount -eq 2
      if (-not ($esArrastre -or $esDobleClic)) { continue }

      # Seleccionar texto con Shift pulsado casi siempre es seleccion de
      # columnas en Excel o de bloque: no interesa.
      if ([Native]::KeyDown(0x10) -or [Native]::KeyDown(0x11) -or [Native]::KeyDown(0x12)) { continue }

      if ($pausado) { continue }

      $espera = if ($esArrastre) { $cfg.settleMs } else { 40 }
      $pending = @{
        At = [datetime]::Now.AddMilliseconds($espera)
        X  = $ev.X
        Y  = $ev.Y
        DX = $inicio.X
        DY = $inicio.Y
      }
    }

    if ($null -ne $pending -and [datetime]::Now -ge $pending.At) {
      $p = $pending
      $pending = $null
      try {
        $sel = Capture-Selection -X $p.X -Y $p.Y -InicioX $p.DX -InicioY $p.DY
        if ($null -ne $sel) { Send-Event $sel }
      } catch {
        if ($cfg.debug) { Send-Event @{ t = 'err'; msg = "$_"; where = 'capture' } }
      }
    }

    # ---- ordenes de Node
    $linea = $null
    if ($queue.TryDequeue([ref]$linea)) {
      if ($linea -eq '__eof__') { break }
      if ($cfg.debug) { Send-Event @{ t = 'cmd'; raw = $linea } }
      try {
        $cmd = $linea | ConvertFrom-Json
        switch ($cmd.cmd) {
          'ping' { Send-Event @{ t = 'pong' } }
          'pause' { $pausado = [bool]$cmd.on }
          'quit' { Send-Event @{ t = 'bye' }; $stop = $true }
          'locate' {
            $rects = Find-InLastRange -Needle $cmd.needle
            Send-Event @{ t = 'located'; rects = $rects }
          }
        }
      } catch {
        Send-Event @{ t = 'err'; msg = "$_"; where = 'cmd' }
      }
      if ($stop) { break }
    }

    if ($vigia.ElapsedMilliseconds -gt 2000) {
      $vigia.Restart()
      if ($ParentPid -gt 0 -and -not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) {
        break
      }
    }

    Start-Sleep -Milliseconds 15
  }
} finally {
  [Native]::Uninstall()
  # El hilo que lee stdin se queda bloqueado en ReadLine y ni Stop-Job lo
  # desbloquea (se queda esperando), asi que se sale del proceso directamente.
  [Console]::Out.Flush()
  [Environment]::Exit(0)
}
