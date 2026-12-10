// Prueba de punta a punta de la captura, sin tocar nada del usuario:
// abre una ventana propia, arrastra el raton por dentro, y comprueba que el
// helper devuelve el texto seleccionado. El raton simulado nunca sale de esa
// ventana porque el script de arrastre aborta si el punto no cae dentro.
import { spawn } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const helper = path.join(root, "helper", "helper.ps1")
const ventanaScript = path.join(root, "test", "ventana-prueba.ps1")
const arrastrarScript = path.join(root, "test", "arrastrar.ps1")

const fallos = []
const comprobar = (ok, mensaje) => {
  console.log(`${ok ? "ok  " : "FALLO"} ${mensaje}`)
  if (!ok) fallos.push(mensaje)
}

const leerLineas = (proc, alRecibir) => {
  let buffer = ""
  proc.stdout.setEncoding("utf8")
  proc.stdout.on("data", (d) => {
    buffer += d
    let i
    while ((i = buffer.indexOf("\n")) >= 0) {
      const linea = buffer.slice(0, i).trim()
      buffer = buffer.slice(i + 1)
      if (linea) alRecibir(linea)
    }
  })
}

async function ejecutar(modo) {
  console.log(`\n--- modo de captura: ${modo}`)

  const base = JSON.parse(fs.readFileSync(path.join(root, "config.json"), "utf8"))
  const config = { ...base, ignoreInjected: false, captureSource: modo, debug: true }
  const configPath = path.join(os.tmpdir(), `rr-test-${modo}-${process.pid}.json`)
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2))

  const ventana = spawn("pwsh", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ventanaScript], {
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  })
  let stderrVentana = ""
  ventana.stderr.setEncoding("utf8")
  ventana.stderr.on("data", (d) => (stderrVentana += d))

  const datos = {}
  const listoVentana = new Promise((resolve, reject) => {
    const t0 = Date.now()
    leerLineas(ventana, (linea) => {
      const [clave, valor] = linea.split("=")
      datos[clave] = Number(valor)
      if (datos.hwnd && datos.caja_w) resolve(datos)
    })
    const t = setInterval(() => {
      if (Date.now() - t0 > 20000) {
        clearInterval(t)
        reject(new Error(`la ventana de prueba no arranco. stderr: ${stderrVentana.slice(0, 300)}`))
      }
    }, 100)
  })

  const eventos = []
  const helperProc = spawn("pwsh", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", helper, "-ConfigPath", configPath], {
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  })
  leerLineas(helperProc, (linea) => {
    try {
      eventos.push(JSON.parse(linea))
    } catch {
      eventos.push({ t: "basura", raw: linea })
    }
  })

  try {
    const v = await listoVentana
    comprobar(v.hwnd > 0, "arranca la ventana de prueba")

    await new Promise((r) => setTimeout(r, 900))
    comprobar(eventos.some((e) => e.t === "ready"), "el helper esta listo antes de arrastrar")

    const x1 = v.caja_x + 10
    const y1 = v.caja_y + 14
    const x2 = v.caja_x + Math.min(430, v.caja_w - 20)
    const y2 = v.caja_y + 14

    const arrastre = spawn(
      "pwsh",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", arrastrarScript, "-Hwnd", String(v.hwnd), "-X1", String(x1), "-Y1", String(y1), "-X2", String(x2), "-Y2", String(y2)],
      { stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
    )
    let salidaArrastre = ""
    let errorArrastre = ""
    arrastre.stdout.setEncoding("utf8")
    arrastre.stderr.setEncoding("utf8")
    arrastre.stdout.on("data", (d) => (salidaArrastre += d))
    arrastre.stderr.on("data", (d) => (errorArrastre += d))
    const codigoArrastre = await new Promise((r) => arrastre.on("exit", r))
    comprobar(
      codigoArrastre === 0,
      `el arrastre se hizo dentro de la ventana de prueba (${salidaArrastre.trim()} ${errorArrastre.trim().slice(0, 200)})`,
    )

    const t0 = Date.now()
    let seleccion = null
    while (Date.now() - t0 < 6000 && !seleccion) {
      seleccion = eventos.find((e) => e.t === "sel")
      if (!seleccion) await new Promise((r) => setTimeout(r, 100))
    }

    comprobar(Boolean(seleccion), "el helper detecta una seleccion con el raton")
    if (!seleccion) {
      for (const e of eventos.filter((x) => x.t === "dbg" || x.t === "err")) {
        console.log("     traza:", JSON.stringify(e))
      }
    }
    if (seleccion) {
      console.log(`     source=${seleccion.source} rects=${seleccion.rects?.length ?? 0} texto="${seleccion.text.slice(0, 55)}"`)
      comprobar(seleccion.text.includes("2+2"), "el texto capturado es el de la ventana")
      comprobar(
        seleccion.inicio && Math.abs(seleccion.inicio.x - x1) <= 4 && Math.abs(seleccion.inicio.y - y1) <= 4,
        "el helper manda el punto donde empezo el arrastre",
      )
      if (modo === "auto") comprobar(seleccion.source === "uia", "en modo auto se usa UI Automation")
      if (modo === "clipboard") comprobar(seleccion.source === "clipboard", "forzando portapapeles se usa Ctrl+C")
    }

    helperProc.stdin.write('{"cmd":"quit"}\n')
    await new Promise((r) => setTimeout(r, 600))
  } catch (e) {
    comprobar(false, e.message)
  } finally {
    try {
      helperProc.kill()
    } catch {}
    try {
      ventana.kill()
    } catch {}
    try {
      fs.unlinkSync(configPath)
    } catch {}
  }
}

await ejecutar("auto")
await ejecutar("clipboard")

console.log(fallos.length ? `\n${fallos.length} fallo(s)` : "\ntodo correcto")
process.exit(fallos.length ? 1 : 0)
