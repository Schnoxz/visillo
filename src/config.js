import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

export const rootDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

const POR_DEFECTO = {
  model: { providerID: "opencode-go", id: "glm-5.3-flash" },
  minDragPx: 14,
  settleMs: 120,
  minChars: 12,
  maxChars: 1600,
  hideAfterMs: 6000,
  estilo: "minimo",
  ignoreInjected: true,
  captureSource: "auto",
  debug: false,
  ignoreProcesses: [],
}

export function loadConfig(archivo) {
  try {
    const crudo = JSON.parse(fs.readFileSync(archivo, "utf8"))
    return {
      ...POR_DEFECTO,
      ...crudo,
      model: { ...POR_DEFECTO.model, ...(crudo.model ?? {}) },
    }
  } catch (e) {
    console.error(`[config] no se pudo leer ${archivo} (${e.message}), uso los valores por defecto`)
    return { ...POR_DEFECTO }
  }
}
