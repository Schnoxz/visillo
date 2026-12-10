import { loadConfig } from "../src/config.js"
import { Answerer } from "../src/opencode.js"

const candidatos = [
  "glm-5.3-flash",
  "hy4-flash",
  "qwen3.8-flash",
  "mimo-v2.6-flash",
  "minimax-m3.1-flash",
]

const base = loadConfig()
const texto = "Pregunta de prueba: cuanto es 2+2? A) 3 B) 4 C) 5"

for (const id of candidatos) {
  const answerer = new Answerer({ ...base, model: { providerID: "opencode-go", id } })
  const tiempos = []
  let respuesta = ""
  let error = ""
  for (let i = 0; i < 2; i++) {
    try {
      const r = await answerer.answer(texto + ` #${id}-${i}`)
      tiempos.push(r.ms)
      respuesta = r.answer
    } catch (e) {
      error = e.message.slice(0, 60)
      break
    }
  }
  if (error) {
    console.log(`${id.padEnd(20)} error: ${error}`)
  } else {
    console.log(`${id.padEnd(20)} ${tiempos.join(" / ")} ms -> "${respuesta}"`)
  }
}
process.exit(0)
