// Comprueba que opencode responde desde Node, sin pasar por la app.
// Sirve para separar un fallo de opencode de un fallo de la app.
import { OpenCode } from "@opencode/client"
import { Service } from "@opencode/client/service"

const endpoint = await Service.ensure()
console.log("servicio:", endpoint.url)

const client = OpenCode.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint) })

const modelos = await client.model.list()
console.log("modelos disponibles:", modelos.data?.length ?? "?")

const t0 = Date.now()
const res = await client.experimental.generate.text({
  prompt: 'Devuelve SOLO JSON: {"answer":"B) 4","why":"..."} para: 2+2=? A) 3 B) 4 C) 5',
  model: { providerID: "opencode-go", id: "glm-5.3-flash" },
})
console.log(`respuesta en ${Date.now() - t0} ms:`, res.text.replace(/\n/g, " ").slice(0, 120))
process.exit(0)
