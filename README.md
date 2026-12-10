# respuesta-rápida

Responde sobre el texto que seleccionas en cualquier aplicación de Windows,
sin cambiar de ventana y sin copiar nada a mano.

Seleccionas una pregunta en el navegador, en un PDF o en Word, sueltas el ratón
y aparece una tarjeta pequeña debajo con la respuesta. Si UI Automation da las
coordenadas de la selección, además marca en amarillo la opción correcta dentro
del texto original.

## Cómo funciona

La app es una ventana transparente y click-through que cubre la pantalla, más un
proceso PowerShell que vigila el ratón de todo el sistema. Ese proceso no usa
módulos nativos de Node: compila un hook `WH_MOUSE_LL` con `Add-Type` y consulta
UI Automation desde .NET.

Cuando sueltas el ratón tras arrastrar (o haces doble clic sobre una palabra),
el helper intenta leer la selección del control que hay debajo. Si UI Automation
no la da, cae a enviar `Ctrl+C` al proceso en primer plano y a leer el
portapapeles, que después restaura. Con el texto en la mano, la app principal
pide la respuesta a opencode y pinta la tarjeta.

El detalle está en [docs/arquitectura.md](docs/arquitectura.md).

## Requisitos

- Windows 10 u 11.
- Node 20 o superior.
- PowerShell 7 (`pwsh`) en el PATH.
- opencode instalado y con el servicio de fondo funcionando. Se comprueba con
  `opencode service status`.

## Puesta en marcha

```powershell
npm install
npm start
```

Si tras `npm install` el binario de Electron no aparece (en este equipo el
postinstall deja el paquete a medias), se arregla con:

```powershell
pwsh -NoProfile -File scripts\fix-electron.ps1
```

Al arrancar no se ve ninguna ventana: la app se queda en la bandeja del sistema,
junto al reloj. Arranca con `npm run dev` para ver los mensajes en la consola.

### Versión instalable

```powershell
npm run exe           # instalador NSIS en dist/
npm run exe-portable  # un único .exe, sin instalar
```

El instalador deja acceso directo en el escritorio y en el menú de inicio, y
arranca la app al terminar. El icono se genera con `npm run iconos` si hay que
rehacerlo.

Instalada, la configuración no se lee de la carpeta del programa (que suele ser
de solo lectura) sino de `%APPDATA%\respuesta-rapida\config.json`. La primera vez
se copia sola; desde el menú de la bandeja se abre directamente.

## Icono en la bandeja

La app no aparece en la barra de tareas a propósito: sus ventanas son
transparentes. Vive en la bandeja del sistema y desde ahí se controla.

| Acción | Qué hace |
|---|---|
| Clic derecho | Menú: Pausar/Reanudar, Iniciar con Windows, Abrir config.json, Abrir carpeta de datos, Salir |
| Doble clic | Pausa o reanuda |
| `Ctrl+Alt+M` (`Ctrl+Alt+P` si está ocupado) | Lo mismo que el doble clic |
| `Ctrl+Alt+Q` | Cerrar |

Con la app en pausa el helper deja de capturar del todo: no consulta UI
Automation ni envía `Ctrl+C`, así que no hay ningún efecto secundario.

Windows 11 esconde los iconos nuevos en el desplegable `^`. La primera vez la
app avisa con una notificación; para dejarlo fijo, arrástralo desde `^` hasta la
barra o actívalo en Configuración → Personalización → Barra de tareas → Otros
iconos de la bandeja.

## Uso

1. Selecciona con el ratón el texto que quieres preguntar.
2. Suelta. Debajo del texto aparece la respuesta en gris, sin recuadro.
3. Haz clic en cualquier sitio o espera unos segundos y desaparece.

Si prefieres ver también la justificación, el tiempo y la etiqueta, pon
`"estilo": "tarjeta"` en `config.json`.

El icono de la bandeja cambia el menú según el estado (Pausar o Reanudar) y el
tooltip dice si está activa.

## Configuración

Todo vive en `config.json`:

| Campo | Para qué sirve |
|---|---|
| `model` | Modelo de opencode: `providerID` e `id`. |
| `minDragPx` | Recorrido mínimo del ratón para considerarlo selección. |
| `settleMs` | Espera tras soltar antes de leer, para que la app pinte la selección. |
| `minChars` | Texto mínimo para responder. Por debajo, se ignora. |
| `maxChars` | Se recorta a esta longitud antes de mandarlo al modelo. |
| `hideAfterMs` | Tiempo que la respuesta se queda en pantalla. |
| `estilo` | `minimo` (por defecto) muestra solo la respuesta en gris, sin caja. `tarjeta` muestra el recuadro con la justificación y el tiempo. |
| `captureSource` | `auto` (UI Automation y luego portapapeles), `uia` o `clipboard`. Sirve para diagnosticar. |
| `ignoreInjected` | Ignora clics generados por software. Las pruebas lo desactivan. |
| `ignoreProcesses` | Apps donde no se toca el teclado, como terminales. |
| `debug` | Trazas extra del helper. |

Los cambios se aplican al reiniciar la app.

## Pruebas

```powershell
npm test
```

- `test/helper-smoke.mjs`: arranca el helper, comprueba el handshake y el cierre.
- `test/capture-e2e.mjs`: abre una ventana propia, arrastra el ratón por dentro y
  verifica que se captura el texto, tanto por UI Automation como por portapapeles.
  El arrastre simulado aborta si el punto no cae dentro de esa ventana.

Otras dos pruebas, que se lanzan aparte porque abren ventanas encima del
escritorio:

```powershell
npm run test:completo   # app real + selección simulada + opencode
npm run test:opencode   # solo comprobar que opencode responde
node test/bench-modelos.mjs   # comparar latencia de varios modelos flash
```

Para revisar el aspecto sin seleccionar nada:

```powershell
npm run captura
npm run captura-resalte
```

Guardan un PNG en `%TEMP%\respuesta-rapida\`.

## Limitaciones conocidas

- **PDF escaneado**: no hay texto que capturar, así que no se responde. Si el
  visor no copia nada, la app se queda callada en vez de inventar.
- **Apps elevadas**: si la aplicación destino corre como administrador y esta no,
  Windows bloquea la inyección de `Ctrl+C`. UI Automation suele seguir
  funcionando, así que hay respuesta pero no siempre resalte.
- **Terminales**: por defecto no se inyecta teclado en ellas, porque `Ctrl+C`
  mata el proceso que esté corriendo. Están en `ignoreProcesses`.
- **No todos los controles dan coordenadas**: un `TextBox` normal devuelve el
  texto pero cero rectángulos, así que solo sale la tarjeta, sin resalte.
- **Portapapeles de imágenes**: se guarda y se restaura solo texto. Si tenías una
  imagen copiada y la app necesita el portapapeles, esa imagen se pierde.
- **El resalte solo aparece cuando UI Automation da rectángulos**. En Brave y
  Chrome sí los da; en apps Electron cerradas, no.

## Si se cae, vuelve sola

La app arranca un guardián aparte (un proceso PowerShell que no depende de ella).
Si el proceso principal desaparece sin un cierre ordenado, el guardián la vuelve
a lanzar en dos segundos.

- Para cerrarla de verdad: menú de la bandeja → **Salir**, o `Ctrl+Alt+Q`. Eso
  escribe una marca de salida limpia y el guardián no la relanza.
- Si la matas desde el Administrador de tareas, la app **volverá**: eso es
  justo lo que se pidió, un fallo no la deja muerta.
- Si se cae cinco veces en diez minutos, el guardián deja de insistir, para no
  entrar en un bucle que caliente el portátil.
- Los errores quedan en `%APPDATA%\respuesta-rapida\errores.log` y lo que hace
  el guardián en `guardian.log`.

## Privacidad

- El texto que seleccionas se envía al modelo a través de opencode, que en este
  equipo usa un proveedor externo. Si no quieres mandar algo, pausa la app antes.
- El portapapeles se guarda y se restaura solo cuando hace falta el `Ctrl+C` de
  reserva. Aun así, las apps de contraseñas están en `ignoreProcesses` para que
  ni siquiera se llegue a intentar.
- La app no escribe nada en disco salvo que la ejecutes en modo captura.

## Problemas y soluciones

- `npm start` no hace nada al seleccionar: comprueba que el helper arranca con
  `npm run dev` y que opencode responde con `opencode service status`.
- El atajo de pausa no funciona: otro programa lo tiene cogido. La app prueba
  alternativas y escribe en consola cuál quedó.
- La tarjeta sale desplazada: suele ser escalado de pantalla. La conversión usa
  `screen.screenToDipPoint`, pero con varios monitores y escalas distintas puede
  desviarse unos píxeles.
