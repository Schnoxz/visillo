import { OpenCode } from "@opencode/client"
import { Service } from "@opencode/client/service"

const endpoint = await Service.ensure()
console.log("endpoint:", endpoint.url)

const client = OpenCode.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint) })

const models = await client.model.list()
console.log("tipo model.list():", Array.isArray(models) ? "array" : Object.keys(models))
console.log("primer modelo:", JSON.stringify(Array.isArray(models) ? models[0] : Object.values(models)[0]).slice(0, 160))

const t0 = Date.now()
const res = await client.experimental.generate.text({
  prompt: 'Responde SOLO con JSON: {"answer":"B) 4"} a la pregunta: 2+2=? A) 3 B) 4 C) 5',
  model: { providerID: "opencode-go", id: "glm-5.3-flash" },
})
console.log(`generate: ${Date.now() - t0} ms ->`, JSON.stringify(res).slice(0, 200))
process.exit(0)
