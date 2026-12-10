const capa = document.getElementById("capa")
const tarjeta = document.getElementById("tarjeta")
const marca = document.getElementById("marca")
const detalle = document.getElementById("detalle")
const respuesta = document.getElementById("respuesta")
const motivo = document.getElementById("motivo")
const puntos = document.getElementById("puntos")

function limpiar() {
  capa.replaceChildren()
  tarjeta.className = "oculta"
  tarjeta.removeAttribute("data-texto")
  detalle.textContent = ""
  respuesta.textContent = ""
  respuesta.hidden = true
  motivo.textContent = ""
  motivo.hidden = true
  puntos.hidden = true
  marca.hidden = false
}

function pintarResaltes(rects) {
  for (const [x, y, ancho, alto] of rects) {
    const bloque = document.createElement("div")
    bloque.className = "resalte"
    bloque.style.left = `${x}px`
    bloque.style.top = `${y}px`
    bloque.style.width = `${ancho}px`
    bloque.style.height = `${alto}px`
    capa.appendChild(bloque)
  }
}

// Coloca la respuesta debajo del texto seleccionado, alineada con el inicio
// del arrastre. Antes se anclaba al punto donde se soltaba el raton, que en una
// seleccion de arriba-izquierda a abajo-derecha es la esquina contraria.
function colocar(rects, punto, inicio) {
  tarjeta.style.visibility = "hidden"
  tarjeta.classList.remove("oculta")

  const anchoVentana = window.innerWidth
  const altoVentana = window.innerHeight
  const ancho = tarjeta.offsetWidth
  const alto = tarjeta.offsetHeight

  let x
  let y
  if (rects.length) {
    const ultimo = rects[rects.length - 1]
    x = ultimo[0]
    y = ultimo[1] + ultimo[3] + 10
    if (y + alto > altoVentana - 8) y = rects[0][1] - alto - 10
  } else if (inicio) {
    // El bloque que ocupa la seleccion es la caja entre donde se pulsa y donde
    // se suelta, asi que se ancla abajo a la izquierda de esa caja.
    const izquierda = Math.min(inicio.x, punto.x)
    const abajo = Math.max(inicio.y, punto.y)
    x = izquierda
    y = abajo + 14
    if (y + alto > altoVentana - 8) y = Math.min(inicio.y, punto.y) - alto - 10
  } else {
    x = punto.x + 6
    y = punto.y + 18
    if (y + alto > altoVentana - 8) y = punto.y - alto - 14
  }

  x = Math.max(8, Math.min(x, anchoVentana - ancho - 8))
  y = Math.max(8, Math.min(y, altoVentana - alto - 8))

  tarjeta.style.left = `${Math.round(x)}px`
  tarjeta.style.top = `${Math.round(y)}px`
  tarjeta.style.visibility = "visible"
}

function mostrar(datos) {
  limpiar()

  // En modo minimo solo se ve la respuesta, en gris y sin caja. El aviso de
  // pausa si lleva fondo, porque es una accion del usuario y hay que verlo.
  const minimo = datos.tipo !== "aviso" && (datos.estilo ?? "minimo") === "minimo"
  tarjeta.classList.toggle("minimo", minimo)

  if (datos.rects?.length) pintarResaltes(datos.rects)

  switch (datos.tipo) {
    case "aviso": {
      tarjeta.classList.add("aviso")
      tarjeta.dataset.texto = datos.texto ?? ""
      marca.hidden = true
      break
    }
    case "error": {
      if (minimo) {
        respuesta.hidden = false
        respuesta.textContent = "sin respuesta"
      } else {
        tarjeta.classList.add("error")
        respuesta.hidden = false
        respuesta.textContent = "No he podido responder"
        motivo.hidden = false
        motivo.textContent = datos.mensaje ?? ""
      }
      break
    }
    case "cargando": {
      puntos.hidden = false
      break
    }
    default: {
      respuesta.hidden = false
      respuesta.textContent = datos.answer ?? ""
      if (!minimo) {
        if (datos.why) {
          motivo.hidden = false
          motivo.textContent = datos.why
        }
        const partes = []
        if (datos.ms) partes.push(`${(datos.ms / 1000).toFixed(1).replace(".", ",")} s`)
        if (datos.desdeCache) partes.push("en caché")
        if (datos.recortado) partes.push("texto recortado")
        detalle.textContent = partes.join(" · ")
      }
    }
  }

  colocar(datos.rects ?? [], datos.punto ?? { x: 0, y: 0 }, datos.inicio ?? null)

  requestAnimationFrame(() => {
    requestAnimationFrame(() => tarjeta.classList.add("visible"))
  })
}

window.overlayApi.onShow(mostrar)
