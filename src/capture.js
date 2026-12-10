import { spawn } from "node:child_process"
import { EventEmitter } from "node:events"
import path from "node:path"

// Habla con helper/helper.ps1 por stdin/stdout: una linea JSON por mensaje.
// El helper lleva todo el peso de la captura; aqui solo se emiten eventos y se
// piden las coordenadas de la respuesta cuando ya se sabe cual es.
export class Capturer extends EventEmitter {
  #proc = null
  #buffer = ""
  #cerrado = false
  #espera = null
  #retraso = 400
  #t0 = 0

  constructor({ helperPath, configPath }) {
    super()
    this.helperPath = helperPath
    this.configPath = configPath
  }

  get vivo() {
    return this.#proc !== null
  }

  start() {
    if (this.#proc) return
    this.#cerrado = false
    this.#t0 = Date.now()

    const script = path.join(this.helperPath, "helper.ps1")
    const proc = spawn(
      "pwsh",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        script,
        "-ConfigPath",
        this.configPath,
        "-ParentPid",
        String(process.pid),
      ],
      { stdio: ["pipe", "pipe", "pipe"], windowsHide: true },
    )
    this.#proc = proc
    this.#buffer = ""

    proc.stdout.setEncoding("utf8")
    proc.stdout.on("data", (trozo) => {
      this.#buffer += trozo
      let corte
      while ((corte = this.#buffer.indexOf("\n")) >= 0) {
        const linea = this.#buffer.slice(0, corte).trim()
        this.#buffer = this.#buffer.slice(corte + 1)
        if (linea) this.#procesar(linea)
      }
    })

    proc.stderr.setEncoding("utf8")
    proc.stderr.on("data", (trozo) => this.emit("stderr", trozo))

    proc.on("error", (e) => this.emit("error", e))

    proc.on("exit", (codigo) => {
      this.#proc = null
      if (this.#espera) {
        this.#espera(null)
        this.#espera = null
      }
      this.emit("exit", codigo)
      if (this.#cerrado) return
      // Si el helper se cae, se relanza con espera creciente para no entrar en
      // un bucle cerrado de procesos.
      const espera = Math.min(this.#retraso * 2, 5000)
      this.#retraso = espera
      setTimeout(() => {
        if (!this.#cerrado) this.start()
      }, espera)
    })
  }

  #procesar(linea) {
    let msg
    try {
      msg = JSON.parse(linea)
    } catch {
      this.emit("error", new Error(`linea no valida del helper: ${linea.slice(0, 200)}`))
      return
    }

    switch (msg.t) {
      case "ready":
        this.#retraso = 400
        this.emit("ready", msg)
        break
      case "sel":
        this.emit("selection", msg)
        break
      case "press":
        this.emit("press")
        break
      case "located":
        if (this.#espera) {
          this.#espera(msg.rects ?? null)
          this.#espera = null
        }
        break
      case "err":
        this.emit("error", new Error(msg.msg))
        break
      case "pong":
      case "bye":
        break
      default:
        this.emit("desconocido", msg)
    }
  }

  #enviar(obj) {
    if (!this.#proc) return false
    try {
      this.#proc.stdin.write(JSON.stringify(obj) + "\n")
      return true
    } catch {
      return false
    }
  }

  // Pide al helper los rectangulos de la respuesta dentro de la seleccion.
  // Devuelve null si no la encuentra o si tarda demasiado: entonces se muestra
  // solo la tarjeta, sin resaltar nada.
  locate(needle, timeout = 900) {
    const limpio = String(needle ?? "").trim().slice(0, 200)
    if (!limpio || !this.#proc) return Promise.resolve(null)

    return new Promise((resolve) => {
      const temporizador = setTimeout(() => {
        if (this.#espera) {
          this.#espera = null
          resolve(null)
        }
      }, timeout)

      this.#espera = (rects) => {
        clearTimeout(temporizador)
        resolve(rects)
      }

      this.#enviar({ cmd: "locate", needle: limpio })
    })
  }

  // Con la app en pausa el helper deja de capturar: ni UI Automation ni Ctrl+C.
  setPaused(valor) {
    this.#enviar({ cmd: "pause", on: Boolean(valor) })
  }

  stop() {
    this.#cerrado = true
    const proc = this.#proc
    if (!proc) return
    this.#enviar({ cmd: "quit" })
    setTimeout(() => {
      if (this.#proc) {
        try {
          this.#proc.kill()
        } catch {}
      }
    }, 400)
  }
}
