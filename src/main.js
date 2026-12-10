import path from "node:path"
import { app, BrowserWindow, globalShortcut, screen } from "electron"
import { configPath, loadConfig, rootDir } from "./config.js"
import { Answerer } from "./opencode.js"
import { Capturer } from "./capture.js"

const config = loadConfig()
if (process.argv.includes("--depurar") || process.env.RR_DEBUG === "1") config.debug = true

const simulacion = process.argv.find((a) => a.startsWith("--simular"))
const conCaptura = process.argv.includes("--captura")

const answerer = new Answerer(config)
const capturer = new Capturer({
  rootDir,
  configPath,
})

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
function mostrar(datos, punto, rectsFisicos = []) {
  const dip = aDip(punto)
  const pantalla = screen.getDisplayNearestPoint(dip)
  const ventana = overlays.get(pantalla.id)
  if (!ventana) return

  for (const [id, otra] of overlays) {
    if (id !== pantalla.id && otra.isVisible()) otra.hide()
  }

  const rects = rectsFisicos.map((r) => {
    const inicio = aDip({ x: r[0], y: r[1] })
    const fin = aDip({ x: r[0] + r[2], y: r[1] + r[3] })
    return [
      inicio.x - pantalla.bounds.x,
      inicio.y - pantalla.bounds.y,
      fin.x - inicio.x,
      fin.y - inicio.y,
    ]
  })

  if (ventana.webContents.isLoading()) {
    ventana.webContents.once("did-finish-load", () => {
      ventana.webContents.send("overlay:show", {
        ...datos,
        rects,
        punto: { x: dip.x - pantalla.bounds.x, y: dip.y - pantalla.bounds.y },
      })
    })
  } else {
    ventana.webContents.send("overlay:show", {
      ...datos,
      rects,
      punto: { x: dip.x - pantalla.bounds.x, y: dip.y - pantalla.bounds.y },
    })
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
  mostrar({ tipo: "cargando", recortado }, sel.point)

  let resultado
  try {
    resultado = await answerer.answer(consulta)
  } catch (e) {
    console.error("[respuesta]", e.message)
    if (turno === secuencia) {
      mostrar({ tipo: "error", mensaje: e.message }, sel.point)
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
    },
    sel.point,
    rects,
  )
  if (config.debug) {
    console.log(
      `[respuesta] ${sel.source} ${resultado.ms} ms · resaltado=${rects.length} · ${resultado.answer.slice(0, 70)}`,
    )
  }
  programarOcultado()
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
    capturer.start()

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
    globalShortcut.unregisterAll()
    capturer.stop()
  })

  app.on("window-all-closed", (e) => e.preventDefault())
}
