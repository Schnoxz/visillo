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
  hideAfterMs: 12000,
  ignoreInjected: true,
  debug: false,
  ignoreProcesses: [],
}

export const configPath = process.env.RR_CONFIG || path.join(rootDir, "config.json")

export function loadConfig() {
  const archivo = configPath
  try {
    const crudo = JSON.parse(fs.readFileSync(archivo, "utf8"))
    return {
      ...POR_DEFECTO,
      ...crudo,
      model: { ...POR_DEFECTO.model, ...(crudo.model ?? {}) },
    }
  } catch (e) {
    console.error("[config] no se pudo leer config.json, uso los valores por defecto:", e.message)
    return { ...POR_DEFECTO }
  }
}
