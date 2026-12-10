// Prueba del guardian: arranca la app en modo desarrollo con el guardian
// activado, la mata y comprueba que vuelve a levantarse.
// Es intrusiva a proposito: cierra las instancias de la app que encuentre.
import { spawn, execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import electronBin from "electron"

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const datos = path.join(process.env.APPDATA, "respuesta-rapida")
const logGuardian = path.join(datos, "guardian.log")

const fallos = []
const comprobar = (ok, mensaje) => {
  console.log(`${ok ? "ok  " : "FALLO"} ${mensaje}`)
  if (!ok) fallos.push(mensaje)
}

// Muchas de estas ordenes devuelven codigo 1 cuando no hay nada que cerrar; el
// codigo no importa, lo que importa es la salida.
const ps = (comando) => {
  try {
    return execFileSync("pwsh", ["-NoProfile", "-Command", comando], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
  } catch (e) {
    return String(e.stdout ?? "").trim()
  }
}

// Deja el terreno limpio: guardian primero, si no relanza la app.
ps(`Get-CimInstance Win32_Process -Filter "Name='pwsh.exe'" | Where-Object { $_.CommandLine -match 'guardian\\.ps1|helper\\.ps1' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`)
ps(`Get-Process electron -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '*respuesta-rapida*' } | Stop-Process -Force`)
ps(`Remove-Item -LiteralPath '${logGuardian}' -Force -ErrorAction SilentlyContinue`)
ps(`Remove-Item -LiteralPath '${path.join(datos, "reinicios.txt")}' -Force -ErrorAction SilentlyContinue`)

const app = spawn(electronBin, ["."], {
  cwd: root,
  env: { ...process.env, RR_GUARDIAN: "1" },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
})

let salida = ""
app.stdout.setEncoding("utf8")
app.stdout.on("data", (d) => (salida += d))
let errores = ""
app.stderr.setEncoding("utf8")
app.stderr.on("data", (d) => (errores += d))

const esperar = async (condicion, ms, que) => {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    if (condicion()) return true
    await new Promise((r) => setTimeout(r, 250))
  }
  console.log(`     timeout esperando ${que}`)
  return false
}

try {
  const arrancada = await esperar(() => salida.includes("[guardian] vigilando"), 25000, "el arranque")
  comprobar(arrancada, "la app arranca y lanza el guardian")

  const escuchando = await esperar(() => salida.includes("[app] escuchando"), 5000, "el aviso de escucha")
  comprobar(escuchando, "la app queda escuchando")

  const guardianes = Number(ps(`@(Get-CimInstance Win32_Process -Filter "Name='pwsh.exe'" | Where-Object { $_.CommandLine -match 'guardian\\.ps1' }).Count`))
  comprobar(guardianes >= 1, `hay un proceso guardian activo (${guardianes})`)

  const marca = ps(`Test-Path -LiteralPath '${path.join(datos, "salida-limpia")}'`)
  comprobar(marca === "False", "al arrancar borra la marca de salida limpia")

  console.log("     matando la app...")
  ps(`Get-Process electron -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '*respuesta-rapida*' } | Stop-Process -Force`)

  const relanzada = await esperar(
    () => fs.existsSync(logGuardian) && /relanzado/.test(fs.readFileSync(logGuardian, "utf8")),
    20000,
    "el relanzamiento",
  )
  comprobar(relanzada, "el guardian relanza la app tras la caida")

  const vivas = Number(ps(`@(Get-Process electron -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '*respuesta-rapida*' }).Count`))
  comprobar(vivas > 0, `la app vuelve a estar en marcha (${vivas} procesos)`)
} catch (e) {
  comprobar(false, e.message)
} finally {
  // Guardian primero: si se para la app antes, la relanza.
  try {
    ps(`Get-CimInstance Win32_Process -Filter "Name='pwsh.exe'" | Where-Object { $_.CommandLine -match 'guardian\\.ps1|helper\\.ps1' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`)
    ps(`Get-Process electron -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '*respuesta-rapida*' } | Stop-Process -Force`)
  } catch {}
}

console.log(fallos.length ? `\n${fallos.length} fallo(s)` : "\ntodo correcto")
process.exit(fallos.length ? 1 : 0)
