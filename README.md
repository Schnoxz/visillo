# Visillo

Selecciona texto en cualquier aplicación de Windows y la respuesta aparece ahí
mismo, en gris y sin recuadros. Funciona sobre el navegador, un PDF, Word o
cualquier ventana, sin cambiar de app y sin copiar nada a mano.

> Un visillo es la cortina fina que se pone por encima de la ventana: deja ver lo
> que hay detrás y no estorba. Es lo que intenta hacer esta app con la pantalla.

![La respuesta aparece debajo de la pregunta seleccionada en un PDF](docs/img/captura-pdf.png)

## Qué hace

Estás leyendo un examen, un correo o una documentación. Seleccionas una pregunta
con el ratón y, al soltar, aparece la respuesta debajo del texto marcado. Si
sigue sin servirte, haz clic en cualquier sitio y desaparece.

- **Global**: no es una extensión ni un plugin de una app concreta.
- **Discreto**: una línea de texto gris, sin ventana ni fondo. Se va sola a los
  seis segundos.
- **Sin sesiones**: cada selección es una llamada suelta al modelo, no ensucia
  ningún historial.
- **Se recupera sola**: si la app se cae, un guardián la vuelve a arrancar.

## Cómo funciona

```
   [App activa]  seleccionas texto con el ratón
        │
        ▼
┌───────────────────────┐   hook global del ratón, filtros,
│ helper (PowerShell)   │   UI Automation y, si falla, Ctrl+C
└──────────┬────────────┘
           │ JSON por stdout
           ▼
┌───────────────────────┐   generate/text
│ app (Electron)        │ ─────────────────▶ opencode
└──────────┬────────────┘ ◀─────────────────
           │ IPC
           ▼
┌───────────────────────┐
│ overlay transparente  │   la respuesta en gris
└───────────────────────┘
```

Dos decisiones que explican casi todo el código:

1. **El hook y UI Automation viven en PowerShell**, no en Node. En Windows eso
   requiere APIs nativas y este proyecto evita módulos compilados: el helper
   compila un hook `WH_MOUSE_LL` con `Add-Type` y consulta UI Automation desde
   .NET. Node se queda con la lógica y la interfaz.
2. **El overlay es una ventana transparente click-through**, no una ventana
   normal. Así no roba el foco y no rompe la selección de la app de origen.

El detalle técnico está en [docs/arquitectura.md](docs/arquitectura.md) y las
pruebas en [docs/pruebas.md](docs/pruebas.md).

## Tecnologías

| Pieza | Qué se usa |
|---|---|
| Aplicación de escritorio | Electron 38, Node.js 24 (ESM) |
| Captura de selección | PowerShell 7, .NET (UI Automation, Win32 por P/Invoke) |
| Modelo | [opencode](https://opencode.ai) con `@opencode/client`, endpoint `generate/text` |
| Interfaz | HTML y CSS sin frameworks (ventana transparente) |
| Empaquetado | electron-builder, instalador NSIS |
| Pruebas | Node sin frameworks, ventanas de prueba en PowerShell |

## Requisitos

- Windows 10 u 11.
- Node 20 o superior.
- PowerShell 7 (`pwsh`) en el PATH.
- opencode instalado y con el servicio de fondo funcionando
  (`opencode service status`).

## Descargarlo en otro equipo

```powershell
git clone https://github.com/Schnoxz/visillo.git
cd visillo
npm install
npm start
```

Si tras `npm install` no aparece `node_modules\electron\dist\electron.exe` (en
algunos equipos el postinstall de Electron deja el paquete a medias), se arregla
con:

```powershell
pwsh -NoProfile -File scripts\fix-electron.ps1
```

Para generar el instalador y el portable:

```powershell
npm run exe           # dist\Visillo Setup x.y.z.exe
npm run exe-portable  # un único .exe
```

## Uso

1. Selecciona con el ratón lo que quieras preguntar.
2. Suelta. La respuesta aparece debajo, alineada con el inicio de la selección.
3. Clic en cualquier sitio, o seis segundos, y desaparece.

La app no aparece en la barra de tareas: vive en la bandeja del sistema. En
Windows 11 los iconos nuevos se esconden en el desplegable `^`; desde ahí puedes
arrastrarlo a la barra.

| Acción | Cómo |
|---|---|
| Pausar o reanudar | Menú de la bandeja, doble clic en el icono o `Ctrl+Alt+M` (`Ctrl+Alt+P` si está ocupado) |
| Salir | Menú de la bandeja o `Ctrl+Alt+Q` |
| Iniciar con Windows | Menú de la bandeja |

Con la app pausada el helper deja de capturar del todo: ni consulta UI
Automation ni envía `Ctrl+C`.

## Configuración

`config.json` en el proyecto, o `%APPDATA%\visillo\config.json` en la
versión instalada.

| Campo | Para qué sirve |
|---|---|
| `model` | Modelo de opencode: `providerID` e `id`. |
| `estilo` | `minimo` (solo la respuesta en gris) o `tarjeta` (con justificación y tiempo). |
| `minDragPx` | Recorrido mínimo del ratón para considerarlo selección. |
| `settleMs` | Espera tras soltar antes de leer la selección. |
| `minChars` / `maxChars` | Cuándo ignorar el texto y cuánto recortar antes de mandarlo. |
| `hideAfterMs` | Tiempo que la respuesta se queda en pantalla. |
| `captureSource` | `auto`, `uia` o `clipboard`, para diagnosticar. |
| `ignoreProcesses` | Apps donde no se toca el teclado (terminales, gestores de contraseñas). |
| `debug` | Trazas extra del helper. |

## Si se cae, vuelve sola

La app lanza un guardián aparte que la relanza si desaparece sin un cierre
ordenado.

- Para cerrarla de verdad: menú de la bandeja → **Salir**, o `Ctrl+Alt+Q`.
- Matarla desde el Administrador de tareas hace que vuelva: es lo que se pidió,
  un fallo no la deja muerta.
- Si se cae cinco veces en diez minutos, el guardián deja de insistir.
- Los errores quedan en `%APPDATA%\visillo\errores.log`.

## Privacidad

El texto que seleccionas se envía al modelo a través de opencode, que usa el
proveedor que tengas configurado. Si no quieres mandar algo, pausa la app antes.
El portapapeles solo se toca cuando UI Automation no da la selección, y se
restaura después.

## Pruebas

```powershell
npm test              # helper y captura (ratón simulado sobre una ventana propia)
npm run test:completo # cadena entera con la app real
npm run test:guardian # mata la app y comprueba que vuelve sola
npm run test:opencode # comprobar que opencode responde
```

## Limitaciones conocidas

- **Solo Windows**. Todo el mecanismo depende de Win32 y UI Automation.
- **El resalte sobre el texto original no se pinta**: los controles probados
  (visor de PDF de Edge, `TextBox` de Win32) devuelven cero rectángulos de texto
  a UI Automation. La respuesta se muestra debajo, no sobre la opción correcta.
- **PDF escaneado**: sin texto no hay nada que capturar.
- **Apps elevadas**: si la app destino corre como administrador y esta no, no se
  puede inyectar `Ctrl+C`.
- **Terminales**: en la lista negra por defecto, porque `Ctrl+C` ahí interrumpe
  el proceso que esté corriendo.

## Licencia

MIT. Ver [LICENSE](LICENSE).
