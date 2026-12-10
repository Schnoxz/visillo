import crypto from "node:crypto"
import { OpenCode } from "@opencode/client"
import { Service } from "@opencode/client/service"

// Se le pide al modelo un JSON cerrado y que copie la respuesta literal del
// texto: de eso depende que luego se pueda resaltar sobre la seleccion.
function construirPrompt(texto) {
  return `Responde sobre un texto que el usuario ha seleccionado en su pantalla.
Devuelve SOLO un objeto JSON valido, sin markdown ni texto alrededor:
{"answer":"...","why":"...","confidence":0.0}

Reglas:
- Si el texto contiene una pregunta con opciones, "answer" debe copiar literalmente la opcion correcta tal y como aparece escrita, letra incluida: "B) 4", no "4".
- Si es una pregunta abierta o algo que hay que explicar, "answer" es la respuesta en 12 palabras como maximo.
- "why" justifica en una sola frase de 15 palabras como maximo.
- Si el texto no es una pregunta ni pide nada, deja "answer" vacio.
- Responde en el mismo idioma del texto seleccionado.

TEXTO:
"""
${texto}
"""`;
}

export function parseAnswer(crudo) {
  const limpio = String(crudo ?? "").trim()
  if (!limpio) return { answer: "", why: "", confidence: 0 }

  const sinCerca = limpio.replace(/^```[a-z]*\s*/i, "").replace(/\s*```$/, "").trim()
  const abre = sinCerca.indexOf("{")
  const cierra = sinCerca.lastIndexOf("}")
  if (abre >= 0 && cierra > abre) {
    try {
      const obj = JSON.parse(sinCerca.slice(abre, cierra + 1))
      return {
        answer: String(obj.answer ?? "").trim(),
        why: String(obj.why ?? "").trim(),
        confidence: Number(obj.confidence) || 0,
      }
    } catch {
      // el modelo a veces devuelve comillas sin escapar: se trata como texto
    }
  }
  return { answer: sinCerca.split(/\r?\n/)[0].slice(0, 160), why: "", confidence: 0 }
}

export class Answerer {
  #client = null
  #cache = new Map()
  #ttl = 10000

  constructor(config) {
    this.config = config
  }

  async #getClient() {
    if (this.#client) return this.#client
    const endpoint = await Service.ensure()
    this.#client = OpenCode.make({
      baseUrl: endpoint.url,
      headers: Service.headers(endpoint),
    })
    return this.#client
  }

  async answer(texto) {
    const clave = crypto.createHash("sha1").update(texto).digest("hex")
    const guardado = this.#cache.get(clave)
    if (guardado && Date.now() - guardado.at < this.#ttl) {
      return { ...guardado.value, cache: true }
    }

    const client = await this.#getClient()
    const t0 = Date.now()
    let crudo = ""
    let ultimoError = null

    // Dos intentos: el servicio local a veces esta reiniciando y devuelve
    // "model not found" durante unos segundos. No merece la pena ensenar ese
    // error al usuario si el segundo intento va a funcionar.
    for (let intento = 0; intento < 2; intento++) {
      try {
        const res = await client.experimental.generate.text(
          { prompt: construirPrompt(texto), model: this.config.model },
          { signal: AbortSignal.timeout(20000) },
        )
        crudo = res?.text ?? ""
        ultimoError = null
        break
      } catch (e) {
        ultimoError = e
        // El endpoint puede haberse reiniciado: se olvida el cliente para que
        // el siguiente intento vuelva a descubrir el servicio.
        this.#client = null
        if (intento === 0) await new Promise((r) => setTimeout(r, 350))
      }
    }

    if (ultimoError) {
      throw new Error(`opencode no responde (${ultimoError?.message ?? ultimoError})`)
    }

    const valor = { ...parseAnswer(crudo), ms: Date.now() - t0 }
    this.#cache.set(clave, { at: Date.now(), value: valor })
    return valor
  }
}
