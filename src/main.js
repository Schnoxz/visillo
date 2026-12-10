import fs from "node:fs"
import path from "node:path"
import { app, BrowserWindow, globalShortcut, Menu, nativeImage, screen, shell, Tray } from "electron"
import { loadConfig, rootDir } from "./config.js"
import { anotarError, lanzarGuardian, limpiarMarcaSalida, marcarSalidaLimpia } from "./guardian.js"
import { Answerer } from "./opencode.js"
import { Capturer } from "./capture.js"

const userData = app.getPath("userData")
app.setAppUserModelId("com.schnoxz.respuestarapida")

// En desarrollo todo sale de la carpeta del proyecto. Empaquetada, la config se
// copia a datos de usuario para poder editarla sin permisos, y el helper se lee
// de app.asar.unpacked porque PowerShell no entiende el formato asar.
function resolverRutas() {
  if (!app.isPackaged) {
    return {
      config: process.env.RR_CONFIG || path.join(rootDir, "config.json"),
      helper: path.join(rootDir, "helper"),
    }
  }
  const config = process.env.RR_CONFIG || path.join(userData, "config.json")
  if (!fs.existsSync(config)) {
    fs.mkdirSync(userData, { recursive: true })
    fs.copyFileSync(path.join(rootDir, "config.json"), config)
  }
  return {
    config,
    helper: path.join(process.resourcesPath, "app.asar.unpacked", "helper"),
  }
}

const rutas = resolverRutas()
const config = loadConfig(rutas.config)
if (process.argv.includes("--depurar") || process.env.RR_DEBUG === "1") config.debug = true

const simulacion = process.argv.find((a) => a.startsWith("--simular"))
const conCaptura = process.argv.includes("--captura")

// El guardian solo tiene sentido con la app instalada; en desarrollo y en las
// pruebas se puede activar a mano con RR_GUARDIAN=1.
const conGuardian = !simulacion && (app.isPackaged || process.env.RR_GUARDIAN === "1")
limpiarMarcaSalida(userData)

process.on("uncaughtException", (error) => {
  anotarError(userData, `uncaughtException: ${error?.stack ?? error}`)
  console.error("[fatal]", error)
  // Salida sin marca: el guardian la vuelve a arrancar.
  app.exit(1)
})

process.on("unhandledRejection", (error) => {
  anotarError(userData, `unhandledRejection: ${error?.stack ?? error}`)
  console.error("[fatal] promesa rechazada sin capturar:", error)
})

const answerer = new Answerer(config)
const capturer = new Capturer({ helperPath: rutas.helper, configPath: rutas.config })

const overlays = new Map()
let pausado = false
let secuencia = 0
let temporizadorOcultar = null

// Electron trabaja en DIP y el helper en pixeles fisicos. screenToDipPoint
// resuelve el cambio sin pelearse con los factores de escala de cada monitor.
function aDip(punto) {
  try {
    const convertido = screen.screenToDipPoint({ x: Math.round(punto.x), y: Math.round(punto.y) })
    if (convertido && Number.isFinite(convertido.x)) return convertido
  } catch {}
  return { x: punto.x, y: punto.y }
}

function crearOverlays() {
  for (const ventana of overlays.values()) ventana.destroy()
  overlays.clear()

  for (const pantalla of screen.getAllDisplays()) {
    const ventana = new BrowserWindow({
      x: pantalla.bounds.x,
      y: pantalla.bounds.y,
      width: pantalla.bounds.width,
      height: pantalla.bounds.height,
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: false,
      show: false,
      webPreferences: {
        preload: path.join(rootDir, "src", "preload.cjs"),
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    })

    ventana.setAlwaysOnTop(true, "screen-saver")
    ventana.setIgnoreMouseEvents(true, { forward: true })
    ventana.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    ventana.loadFile(path.join(rootDir, "src", "overlay", "index.html"))

    // Si el renderer se cae, la ventana se queda en blanco: se recarga sola.
    ventana.webContents.on("render-process-gone", (_evento, detalles) => {
      anotarError(userData, `renderer del overlay caido: ${JSON.stringify(detalles)}`)
      try {
        ventana.reload()
      } catch {}
    })

    overlays.set(pantalla.id, ventana)
  }
}

function ocultarTodo() {
  clearTimeout(temporizadorOcultar)
  temporizadorOcultar = null
  for (const ventana of overlays.values()) {
    if (ventana.isVisible()) ventana.hide()
  }
}

function programarOcultado(ms = config.hideAfterMs) {
  clearTimeout(temporizadorOcultar)
  temporizadorOcultar = setTimeout(ocultarTodo, ms)
}

// Manda el aviso a la pantalla donde esta el puntero y oculta el resto.
function mostrar(datos, punto, rectsFisicos = [], inicio = null) {
  const dip = aDip(punto)
  const pantalla = screen.getDisplayNearestPoint(dip)
  const ventana = overlays.get(pantalla.id)
  if (!ventana) return

  for (const [id, otra] of overlays) {
    if (id !== pantalla.id && otra.isVisible()) otra.hide()
  }

  const rects = rectsFisicos.map((r) => {
    const inicio_ = aDip({ x: r[0], y: r[1] })
    const fin = aDip({ x: r[0] + r[2], y: r[1] + r[3] })
    return [
      inicio_.x - pantalla.bounds.x,
      inicio_.y - pantalla.bounds.y,
      fin.x - inicio_.x,
      fin.y - inicio_.y,
    ]
  })

  const local = (p) => ({ x: p.x - pantalla.bounds.x, y: p.y - pantalla.bounds.y })
  const inicioDip = inicio ? aDip(inicio) : null

  const carga = {
    ...datos,
    rects,
    punto: local(aDip(punto)),
    inicio: inicioDip ? local(inicioDip) : null,
  }

  if (ventana.webContents.isLoading()) {
    ventana.webContents.once("did-finish-load", () => {
      ventana.webContents.send("overlay:show", carga)
    })
  } else {
    ventana.webContents.send("overlay:show", carga)
  }

  if (!ventana.isVisible()) ventana.showInactive()
  ventana.moveTop()
}

async function alSeleccionar(sel) {
  if (pausado) return

  const texto = String(sel.text ?? "").trim()
  if (texto.length < config.minChars) return

  const recortado = texto.length > config.maxChars
  const consulta = recortado ? texto.slice(0, config.maxChars) : texto
  const turno = ++secuencia

  ocultarTodo()
  mostrar({ tipo: "cargando", recortado, estilo: config.estilo }, sel.point, [], sel.inicio)

  let resultado
  try {
    resultado = await answerer.answer(consulta)
  } catch (e) {
    console.error("[respuesta]", e.message)
    if (turno === secuencia) {
      mostrar({ tipo: "error", mensaje: e.message, estilo: config.estilo }, sel.point, [], sel.inicio)
      programarOcultado(6000)
    }
    return
  }
  if (turno !== secuencia) return

  if (!resultado.answer) {
    ocultarTodo()
    return
  }

  let rects = []
  if (sel.source === "uia" && Array.isArray(sel.rects) && sel.rects.length) {
    const encontrados = await capturer.locate(resultado.answer)
    if (turno !== secuencia) return
    if (encontrados) rects = encontrados
  }

  mostrar(
    {
      tipo: "respuesta",
      answer: resultado.answer,
      why: resultado.why,
      recortado,
      desdeCache: Boolean(resultado.cache),
      ms: resultado.ms,
      estilo: config.estilo,
    },
    sel.point,
    rects,
    sel.inicio,
  )
  if (config.debug) {
    console.log(
      `[respuesta] ${sel.source} ${resultado.ms} ms · resaltado=${rects.length} · ${resultado.answer.slice(0, 70)}`,
    )
  }
  programarOcultado()
}

let bandeja = null

function rutaIcono() {
  return path.join(rootDir, "src", "assets", "tray-32.png")
}

function actualizarBandeja() {
  if (!bandeja) return
  bandeja.setToolTip(pausado ? "Respuesta rápida (pausada)" : "Respuesta rápida (activa)")
  bandeja.setContextMenu(
    Menu.buildFromTemplate([
      { label: pausado ? "Reanudar" : "Pausar", click: alternarPausa },
      { type: "separator" },
      {
        label: "Iniciar con Windows",
        type: "checkbox",
        checked: app.getLoginItemSettings().openAtLogin,
        click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked }),
      },
      { label: "Abrir config.json", click: () => shell.openPath(rutas.config) },
      { label: "Abrir carpeta de datos", click: () => shell.openPath(userData) },
      { type: "separator" },
      { label: "Salir", click: () => app.quit() },
    ]),
  )
}

function crearBandeja() {
  const imagen = nativeImage.createFromPath(rutaIcono())
  bandeja = new Tray(imagen.isEmpty() ? nativeImage.createEmpty() : imagen.resize({ width: 16, height: 16 }))
  bandeja.on("double-click", alternarPausa)
  actualizarBandeja()

  if (config.debug) console.log("[bandeja] icono cargado:", !imagen.isEmpty(), rutaIcono())

  // Windows 11 esconde los iconos nuevos en el desplegable de la bandeja. La
  // primera vez se avisa, porque si no la app parece que no ha arrancado.
  const marca = path.join(userData, "primer-arranque")
  if (!fs.existsSync(marca)) {
    try {
      fs.mkdirSync(userData, { recursive: true })
      fs.writeFileSync(marca, new Date().toISOString())
    } catch {}
    bandeja.displayBalloon({
      title: "Respuesta rápida está activa",
      content: "Selecciona texto y suelta el ratón. Si no ves el icono, búscalo en el menú ^ de la bandeja.",
      iconType: "info",
    })
  }
}

// Si el atajo preferido ya lo tiene otro programa, se prueban alternativas en
// vez de quedarse sin poder pausar la app.
function registrarAtajo(preferido, alternativas, accion) {
  for (const acelerador of [preferido, ...alternativas]) {
    try {
      if (globalShortcut.register(acelerador, accion)) return acelerador
    } catch {}
  }
  return null
}

function alternarPausa() {
  pausado = !pausado
  capturer.setPaused(pausado)
  actualizarBandeja()
  mostrar({ tipo: "aviso", texto: pausado ? "Pausado" : "Activo" }, screen.getCursorScreenPoint())
  programarOcultado(1400)
}

// Banco de pruebas: mete una seleccion falsa en el mismo circuito que usa el
// helper, y opcionalmente guarda una captura de la ventana para revisarla.
async function ejecutarSimulacion() {
  const puntero = screen.getCursorScreenPoint()
  const pantalla = screen.getDisplayNearestPoint(puntero)

  if (simulacion === "--simular-resalte") {
    const ancla = screen.dipToScreenPoint({
      x: pantalla.bounds.x + 420,
      y: pantalla.bounds.y + 320,
    })
    const rects = [
      [ancla.x, ancla.y, 300, 22],
      [ancla.x, ancla.y + 25, 220, 22],
    ]
    mostrar(
      {
        tipo: "respuesta",
        answer: "B) 4",
        why: "Sumar 2 y 2 da 4, la opcion B es la unica correcta.",
        ms: 1240,
      },
      ancla,
      rects,
    )
  } else {
    await alSeleccionar({
      text: "Pregunta de prueba: cuanto es 2+2? A) 3 B) 4 C) 5",
      rects: [],
      source: "clipboard",
      point: puntero,
      inicio: { x: puntero.x - 260, y: puntero.y - 60 },
    })
  }

  if (conCaptura) {
    const fs = await import("node:fs")
    const ventana = overlays.get(pantalla.id)
    if (ventana) {
      await new Promise((r) => setTimeout(r, 900))
      const imagen = await ventana.capturePage()
      const destino = path.join(process.env.TEMP, "respuesta-rapida")
      fs.mkdirSync(destino, { recursive: true })
      const archivo = path.join(destino, `simulacion-${Date.now()}.png`)
      fs.writeFileSync(archivo, imagen.toPNG())
      console.log("[simulacion] captura en", archivo)
    }
    setTimeout(() => app.quit(), 300)
  }
}

capturer.on("selection", (sel) => {
  if (config.debug) {
    const recorte = String(sel.text ?? "").replace(/\s+/g, " ").slice(0, 60)
    console.log(`[sel] ${sel.source} · ${String(sel.text ?? "").length} car · rects=${sel.rects?.length ?? 0} · ${recorte}`)
  }
  alSeleccionar(sel).catch((e) => console.error("[respuesta]", e))
})
capturer.on("press", () => ocultarTodo())
capturer.on("error", (e) => console.error("[helper]", e.message))
capturer.on("exit", (codigo) => {
  if (codigo !== 0 && codigo !== null) console.error("[helper] termino con codigo", codigo)
})

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on("second-instance", () => {})

  app.whenReady().then(() => {
    crearOverlays()
    crearBandeja()
    capturer.start()

    if (conGuardian) {
      const activo = lanzarGuardian({
        helperDir: rutas.helper,
        datos: userData,
        exe: process.execPath,
        argumentos: app.isPackaged ? "" : `"${rootDir}"`,
        directorio: app.isPackaged ? "" : rootDir,
      })
      console.log(`[guardian] ${activo ? "vigilando" : "no se pudo lanzar"}`)
    }

    const atajoPausa = registrarAtajo(
      config.shortcuts?.pause ?? "Control+Alt+M",
      ["Control+Alt+P", "Control+Shift+Alt+P"],
      alternarPausa,
    )
    const atajoSalir = registrarAtajo(config.shortcuts?.quit ?? "Control+Alt+Q", ["Control+Shift+Alt+Q"], () =>
      app.quit(),
    )

    screen.on("display-added", crearOverlays)
    screen.on("display-removed", crearOverlays)
    screen.on("display-metrics-changed", crearOverlays)

    console.log("[app] escuchando.")
    console.log(`[app] pausa: ${atajoPausa ?? "no disponible"} · salir: ${atajoSalir ?? "no disponible"}`)

    if (simulacion) {
      setTimeout(() => {
        ejecutarSimulacion().catch((e) => {
          console.error("[simulacion]", e)
          app.quit()
        })
      }, 1500)
    }
  })

  app.on("will-quit", () => {
    marcarSalidaLimpia(userData)
    globalShortcut.unregisterAll()
    capturer.stop()
    bandeja?.destroy()
  })

  app.on("window-all-closed", (e) => e.preventDefault())
}
