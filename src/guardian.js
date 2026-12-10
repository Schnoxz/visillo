import { spawn } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

// Lanza el guardian desacoplado de la app: si la app muere sin cierre limpio,
// el guardian la vuelve a arrancar. No se espera a que termine y no comparte
// consola con ella.
export function lanzarGuardian({ helperDir, datos, exe, argumentos = "", directorio = "" }) {
  const script = path.join(helperDir, "guardian.ps1")
  if (!fs.existsSync(script)) return false

  try {
    const hijo = spawn(
      "pwsh",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        script,
        "-ProcesoId",
        String(process.pid),
        "-Exe",
        exe,
        "-Datos",
        datos,
        ...(argumentos ? ["-Argumentos", argumentos] : []),
        ...(directorio ? ["-Directorio", directorio] : []),
      ],
      // Sin "detached": en Windows, un PowerShell lanzado en un grupo de
      // procesos nuevo y sin consola termina con codigo 0 sin ejecutar nada.
      // Con stdio ignorado y unref() el hijo sobrevive igualmente a la app.
      { detached: false, stdio: "ignore", windowsHide: true },
    )
    hijo.unref()
    return true
  } catch {
    return false
  }
}

// La marca solo existe tras un cierre limpio. Al arrancar se borra para que un
// fallo posterior no se confunda con una salida voluntaria.
export function limpiarMarcaSalida(datos) {
  try {
    fs.rmSync(path.join(datos, "salida-limpia"), { force: true })
  } catch {}
}

export function marcarSalidaLimpia(datos) {
  try {
    fs.mkdirSync(datos, { recursive: true })
    fs.writeFileSync(path.join(datos, "salida-limpia"), new Date().toISOString())
  } catch {}
}

export function anotarError(datos, texto) {
  try {
    fs.mkdirSync(datos, { recursive: true })
    fs.appendFileSync(
      path.join(datos, "errores.log"),
      `${new Date().toISOString()} ${texto}\n`,
      "utf8",
    )
  } catch {}
}
