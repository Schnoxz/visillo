// Prueba completa: arranca la app real, simula una seleccion en una ventana
// propia y espera a que la app responda. Es la unica prueba que recorre todo el
// camino: hook -> helper -> main -> opencode -> overlay.
import { spawn } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import electronBin from "electron"

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const ventanaScript = path.join(root, "test", "ventana-prueba.ps1")
const arrastrarScript = path.join(root, "test", "arrastrar.ps1")
const electron = electronBin

const fallos = []
const comprobar = (ok, mensaje) => {
  console.log(`${ok ? "ok  " : "FALLO"} ${mensaje}`)
  if (!ok) fallos.push(mensaje)
}

const base = JSON.parse(fs.readFileSync(path.join(root, "config.json"), "utf8"))
const config = { ...base, ignoreInjected: false, captureSource: "auto", debug: true }
const configPath = path.join(os.tmpdir(), `rr-completo-${process.pid}.json`)
fs.writeFileSync(configPath, JSON.stringify(config, null, 2))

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

const salidaApp = []
const app = spawn(electron, [".", "--depurar"], {
  cwd: root,
  env: { ...process.env, RR_CONFIG: configPath, RR_DEBUG: "1" },
  stdio: ["ignore", "pipe", "pipe"],
})
leerLineas(app, (linea) => {
  salidaApp.push(linea)
  if (linea.includes("[respuesta]")) console.log(`     app: ${linea}`)
})
let stderrApp = ""
app.stderr.setEncoding("utf8")
app.stderr.on("data", (d) => (stderrApp += d))

const esperarEnApp = (patron, ms) =>
  new Promise((resolve) => {
    const t0 = Date.now()
    const t = setInterval(() => {
      const hit = salidaApp.find((l) => l.includes(patron))
      if (hit || Date.now() - t0 > ms) {
        clearInterval(t)
        resolve(hit ?? null)
      }
    }, 150)
  })

let ventana = null

try {
  const listo = await esperarEnApp("[app] escuchando", 30000)
  comprobar(Boolean(listo), "la app arranca y se queda escuchando")
  if (!listo) throw new Error(`no arranco. stderr: ${stderrApp.slice(0, 400)}`)

  ventana = spawn("pwsh", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ventanaScript], {
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  })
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
        reject(new Error("la ventana de prueba no arranco"))
      }
    }, 100)
  })

  const v = await listoVentana
  await new Promise((r) => setTimeout(r, 900))

  const arrastre = spawn(
    "pwsh",
    [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      arrastrarScript,
      "-Hwnd",
      String(v.hwnd),
      "-X1",
      String(v.caja_x + 10),
      "-Y1",
      String(v.caja_y + 14),
      "-X2",
      String(v.caja_x + Math.min(430, v.caja_w - 20)),
      "-Y2",
      String(v.caja_y + 14),
    ],
    { stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
  )
  const codigoArrastre = await new Promise((r) => arrastre.on("exit", r))
  comprobar(codigoArrastre === 0, "el arrastre se hizo dentro de la ventana de prueba")

  const respuesta = await esperarEnApp("[respuesta]", 25000)
  comprobar(Boolean(respuesta), "la app responde a la seleccion")
} catch (e) {
  comprobar(false, e.message)
} finally {
  try {
    ventana?.kill()
  } catch {}
  try {
    app.kill()
  } catch {}
  try {
    fs.unlinkSync(configPath)
  } catch {}
}

console.log(fallos.length ? `\n${fallos.length} fallo(s)` : "\ntodo correcto")
process.exit(fallos.length ? 1 : 0)
