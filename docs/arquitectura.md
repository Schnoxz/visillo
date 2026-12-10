# Arquitectura

## Piezas

```
   [App activa]
        │  (1) seleccionas con el ratón
        ▼
┌───────────────────────────┐
│ helper/helper.ps1         │   proceso único, siempre vivo
│  · hook WH_MOUSE_LL       │
│  · filtros                │
│  · UI Automation          │
│  · Ctrl+C de reserva      │
└─────────────┬─────────────┘
              │ (2) JSON por stdout
              ▼
┌───────────────────────────┐        (3) POST generate/text
│ src/main.js (Electron)    │ ─────────────────────────────▶ opencode
│  · opencode               │ ◀─────────────────────────────
│  · caché                  │        (4) {answer, why}
└─────────────┬─────────────┘
              │ (5) IPC
              ▼
┌───────────────────────────┐
│ src/overlay (transparente)│
│  resalte + tarjeta        │
└───────────────────────────┘
```

El helper hace la parte que solo se puede hacer en PowerShell/.NET: engancharse
al ratón del sistema y preguntar a UI Automation. Node no puede hacer ninguna de
las dos cosas sin módulos nativos, y este equipo no tiene herramienta de
compilación de C++.

## Protocolo helper ↔ Node

Una línea JSON por mensaje. El helper escribe en stdout; Node escribe órdenes en
stdin por un hilo aparte (`Start-ThreadJob`) para no bloquear el bucle de
mensajes que atiende el hook.

Helper → Node:

```json
{"t":"ready","pid":1234}
{"t":"press"}
{"t":"sel","text":"...","rects":[[x,y,w,h]],"source":"uia","point":{"x":1,"y":2},"process":"brave.exe"}
{"t":"located","rects":[[x,y,w,h]]}
{"t":"dbg","paso":"clip-now","ok":true,"ms":84}
{"t":"err","msg":"..."}
```

Node → helper:

```json
{"cmd":"locate","needle":"B) 4"}
{"cmd":"ping"}
{"cmd":"quit"}
```

`locate` existe porque el resalte necesita los rectángulos de la respuesta dentro
de la selección, y eso solo lo sabe el helper, que es quien tiene el rango vivo.

## Flujo con tiempos

Medidos en este equipo, no estimados:

| Paso | Tiempo |
|---|---|
| UI Automation en el punto + subir al `Document` | 3-36 ms (el primero de una página tarda más) |
| Ctrl+C simulado + lectura del portapapeles | ~80-190 ms |
| `generate/text` con un modelo flash | 1,5-3 s según carga |
| Pintado de la tarjeta tras la respuesta | < 20 ms |
| Consumo del helper en reposo | 0,16 % de un núcleo |

La tarjeta de "cargando" aparece antes de llamar al modelo, así que la espera se
ve como algo que ya está pasando y no como un botón que no responde.

## Decisiones

**Hook de ratón en vez de atajo.** Se pidió automático al soltar. Un atajo
obligaría a un gesto extra en cada pregunta. El coste es que hay que filtrar
mucho, porque no todo arrastre es una selección.

**UI Automation primero y portapapeles después.** La primera da texto y
coordenadas sin tocar nada del usuario; la segunda funciona en cualquier app pero
pisa el portapapeles un instante. Se usa la primera siempre que responda.

**El portapapeles se detecta por número de secuencia.** Comparar el texto antes
y después fallaba cuando el usuario seleccionaba justo lo que ya tenía copiado.
`GetClipboardSequenceNumber` cambia con cada escritura aunque el contenido sea
idéntico, y eso lo arregla.

**Filtro de campo editable.** Si el control que hay debajo se puede escribir, no
se responde. Sin esto, seleccionar una palabra para ponerla en negrita abriría
una tarjeta cada vez.

**Lista negra de terminales.** En una consola, `Ctrl+C` no copia: manda una señal
de interrupción al proceso que esté corriendo. Ahí solo se intenta UI Automation.

**Sin módulos nativos.** `robotjs` y compañía necesitan Visual Studio Build
Tools. El hook y las llamadas al sistema se compilan en caliente con `Add-Type`
dentro del helper.

**Proceso persistente.** Lanzar `pwsh` en cada selección cuesta medio segundo.
Dejarlo escuchando baja el coste a milisegundos, a cambio de tener que cerrarlo
bien y relanzarlo si se cae.

**DPI explícito.** El helper declara `PER_MONITOR_AWARE_V2` antes de tocar UI
Automation. Sin eso, en una pantalla al 125 % devuelve coordenadas escaladas y
el resalte cae desplazado. Electron trabaja en DIP, así que `main.js` convierte
con `screen.screenToDipPoint`.

**Una ventana por monitor.** El overlay cubre la pantalla entera y es
click-through. Dibujar varios rectángulos y la tarjeta en la misma ventana evita
el baile de mover ventanas pequeñas.

## Empaquetado

`npm run exe` compila con electron-builder y deja el instalador en `dist/`.

Tres detalles que obliga el empaquetado:

- **El helper no puede ir dentro del asar.** PowerShell no sabe leer ese formato,
  así que `helper/**` se marca como `asarUnpack` y se ejecuta desde
  `resources/app.asar.unpacked/helper`.
- **La configuración se copia a `%APPDATA%\respuesta-rapida\config.json`** la
  primera vez. La carpeta del programa puede ser de solo lectura y el usuario
  tiene que poder editar el modelo y los umbrales.
- **El icono se dibuja por código** con `scripts/make-icon.ps1` (System.Drawing),
  así que no hay binarios opacos en el repositorio: se regenera cuando haga falta.

La app no aparece en la barra de tareas. Vive en la bandeja y se controla desde
su menú: pausar, arrancar con Windows, abrir configuración y salir.

**Modo mínimo por defecto.** El usuario pidió algo discreto: una línea en gris,
sin caja, que se lea sin llamar la atención. La tarjeta con justificación y
tiempo sigue existiendo por si algún día hace falta (`estilo: "tarjeta"`), pero
no es lo que sale por defecto.

## Si la app se cae

Un proceso aparte (`helper/guardian.ps1`) vigila el PID de la app y la relanza si
desaparece sin cierre limpio. Se lanza desacoplado y no comparte consola.

- La app escribe `salida-limpia` en `will-quit`. Al arrancar borra esa marca.
- El guardián, al ver que el proceso desaparece, comprueba la marca: si existe,
  se va; si no, relanza.
- Freno de 5 reinicios en 10 minutos, guardado en `reinicios.txt`.
- Un `uncaughtException` en el proceso principal escribe en `errores.log` y sale
  con `app.exit(1)`, que no dispara `will-quit`: el guardián lo relanza.
- Si se cae el renderer de una ventana, se recarga sola.

## Lo que no se hace

- No hay extensión de navegador: se descartó para que funcione igual en PDF,
  Word y apps nativas.
- No se crean sesiones en opencode: una llamada de un solo uso por selección,
  sin historial.
- No se guarda nada en disco salvo `config.json` y los PNG de las pruebas.
