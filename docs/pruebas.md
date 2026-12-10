# Pruebas

## Automáticas

| Prueba | Qué comprueba | Estado |
|---|---|---|
| `npm test` → `helper-smoke.mjs` | El helper arranca, contesta a `ping`, `locate` sin selección previa y sale con código 0 sin escribir en stderr | pasa |
| `npm test` → `capture-e2e.mjs` (modo auto) | Un arrastre real dentro de una ventana propia se convierte en un evento `sel` con el texto correcto | pasa |
| `npm test` → `capture-e2e.mjs` (modo portapapeles) | Con la captura forzada a `clipboard`, el `Ctrl+C` simulado devuelve el texto seleccionado | pasa |
| `npm run test:completo` | App real: hook, helper, opencode y respuesta | pasa |
| `npm run test:opencode` | El servicio de opencode responde desde Node | pasa |
| `Respuesta Rapida.exe --simular --captura` | La versión empaquetada recorre la cadena completa y saca la captura | pasa |
| `npm run test:guardian` | Arranca con guardián, mata la app y comprueba que vuelve a levantarse sola | pasa |
| Cierre limpio con guardián activo | Con la marca de salida, el guardián no relanza | comprobado a mano |
| Icono en la bandeja | Aparece en el desplegable `^` de Windows 11, que es donde Windows pone los iconos nuevos | comprobado con captura de pantalla |

El arrastre simulado solo se hace si el punto de destino pertenece a la ventana
de prueba (`WindowFromPoint` + `GetAncestor`). Si algo la tapa, la prueba aborta
sin pulsar nada. El cursor se devuelve a donde estaba al terminar.

Comprobación visual con `npm run captura` y `npm run captura-resalte`: se revisa
el PNG resultante (tarjeta, resalte, sin puntos de carga sueltos).

## Fallos que salieron durante el desarrollo

Se dejan anotados porque cada uno volvería a aparecer si se toca esa parte:

- **Los puntos de carga seguían visibles con la respuesta.** El selector `#puntos`
  con `display: flex` gana a la regla del navegador para `[hidden]`. Se arregló
  con `[hidden] { display: none !important }`.
- **`Get-Clipboard -Format Text` no existe** en esta versión de PowerShell. Se
  quitó el parámetro.
- **Se perdían selecciones repetidas.** Se comparaba el texto del portapapeles
  antes y después; si el usuario seleccionaba justo lo que ya tenía copiado, no
  se detectaba. Ahora se usa `GetClipboardSequenceNumber`, que cambia siempre.
- **El helper se quedaba huérfano** si la app moría de golpe. Ahora vigila el PID
  del padre cada dos segundos y se cierra.
- **El helper se quedaba colgado al salir** porque el hilo que lee stdin no se
  desbloquea ni con `Stop-Job`. Se sale con `[Environment]::Exit(0)`.
- **Mediciones de CPU contaminadas** por helpers huérfanos de pruebas anteriores.
  Hay que matarlos antes de medir.
- **El postinstall de Electron** deja el binario a medias en este equipo. Se
  resuelve con `scripts/fix-electron.ps1`.
- **`Ctrl+Alt+M` ya estaba ocupado** en este equipo y no se podía pausar. Ahora
  se prueban alternativas y se escribe en consola cuál quedó.
- **La respuesta salía en la esquina opuesta a la selección.** Se anclaba al
  punto donde se soltaba el ratón, así que al arrastrar de arriba-izquierda a
  abajo-derecha aparecía al final del texto. Ahora el helper manda también el
  punto donde empezó el arrastre y la etiqueta se coloca debajo del bloque,
  alineada con su borde izquierdo.

## Lo que no está probado

- Una selección real en Brave, Word o un PDF: eso hay que hacerlo a mano.
- Varios monitores con escalas distintas.
- Apps elevadas (como administrador).
- PDF escaneado, que no tiene texto.

## El resalte sobre el texto original

`TextPatternRange.GetBoundingRectangles()` devuelve cero rectángulos tanto en el
visor de PDF de Edge como en un `TextBox` de Win32, que son los dos casos que he
podido probar con una selección real. Sin coordenadas no se puede pintar encima
del texto, así que el resalte amarillo no llega a activarse en la práctica.

Por eso el modo por defecto es `minimo`: una línea en gris debajo de la
selección, sin caja. Si algún día algún control devuelve rectángulos, el resalte
seguirá ahí sin tocar nada, pero no se cuenta con él.
