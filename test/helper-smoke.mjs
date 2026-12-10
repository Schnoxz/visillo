// Prueba del helper sin tocar el raton ni el portapapeles del usuario.
// Arranca el proceso, comprueba el handshake, las ordenes y el cierre limpio.
import { spawn } from "node:child_process"
import { fileURLToPath } from "node:url"
import path from "node:path"

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const helper = path.join(root, "helper", "helper.ps1")
const config = path.join(root, "config.json")

const ps = spawn("pwsh", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", helper, "-ConfigPath", config, "-ParentPid", String(process.pid)], {
  stdio: ["pipe", "pipe", "pipe"],
  windowsHide: true,
})

// Se registra antes de nada: si el proceso sale rapido, un listener tardio no
// se enteraria y el test se quedaria esperando para siempre.
const salida = new Promise((resolve) => ps.on("exit", resolve))

const eventos = []
let buffer = ""
let stderr = ""

ps.stdout.on("data", (d) => {
  buffer += d.toString("utf8")
  let i
  while ((i = buffer.indexOf("\n")) >= 0) {
    const linea = buffer.slice(0, i).trim()
    buffer = buffer.slice(i + 1)
    if (!linea) continue
    try {
      eventos.push(JSON.parse(linea))
    } catch {
      eventos.push({ t: "basura", raw: linea })
    }
  }
})
ps.stderr.on("data", (d) => (stderr += d.toString("utf8")))

const esperar = (tipo, ms = 15000) =>
  new Promise((resolve, reject) => {
    const t0 = Date.now()
    const timer = setInterval(() => {
      const hit = eventos.find((e) => e.t === tipo)
      if (hit) {
        clearInterval(timer)
        resolve(hit)
      } else if (Date.now() - t0 > ms) {
        clearInterval(timer)
        reject(new Error(`timeout esperando "${tipo}". Recibido: ${JSON.stringify(eventos)}. stderr: ${stderr.slice(0, 400)}`))
      }
    }, 40)
  })

const fallos = []
const comprobar = (ok, mensaje) => {
  console.log(`${ok ? "ok  " : "FALLO"} ${mensaje}`)
  if (!ok) fallos.push(mensaje)
}

try {
  const ready = await esperar("ready")
  comprobar(typeof ready.pid === "number", "el helper arranca y anuncia ready")

  ps.stdin.write('{"cmd":"ping"}\n')
  await esperar("pong")
  comprobar(true, "responde a ping")

  ps.stdin.write('{"cmd":"locate","needle":"cualquier cosa"}\n')
  const located = await esperar("located")
  comprobar(located.rects === null || located.rects === undefined, "locate sin seleccion previa devuelve null")

  ps.stdin.write('{"cmd":"quit"}\n')
  await esperar("bye")
  const codigo = await salida
  comprobar(codigo === 0, `sale con codigo 0 (fue ${codigo})`)
  comprobar(!eventos.some((e) => e.t === "basura"), "todas las lineas son JSON valido")
  comprobar(stderr.trim() === "", "no escribe nada en stderr")
} catch (e) {
  comprobar(false, e.message)
  ps.kill()
}

console.log(fallos.length ? `\n${fallos.length} fallo(s)` : "\ntodo correcto")
process.exit(fallos.length ? 1 : 0)
