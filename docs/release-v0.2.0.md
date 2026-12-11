Primera versión con el nombre definitivo. El proyecto se llamaba `respuesta-rápida`
y ahora es **Visillo**: la cortina fina que se pone por encima de la ventana,
deja ver lo que hay detrás y no estorba.

## Qué incluye

- Instalador por usuario para Windows (no pide administrador).
- Acceso directo en el escritorio y en el menú de inicio.
- Icono en la bandeja del sistema, con menú para pausar, arrancar con Windows y
  salir.
- Guardián que relanza la app si se cierra por un error.

## Cómo funciona

Seleccionas texto con el ratón y, al soltar, la respuesta aparece debajo,
alineada con el inicio de la selección: una línea en gris, sin caja ni
etiquetas. Se va sola a los seis segundos o al hacer clic en cualquier sitio.

## Requisitos

- Windows 10 u 11.
- PowerShell 7 (`pwsh`) en el PATH.
- [opencode](https://opencode.ai) instalado y con el servicio de fondo activo
  (`opencode service status`). La app usa su API local para responder.

## Primeros pasos

1. Instala y abre. No verás ninguna ventana: la app se queda en la bandeja.
2. Si no aparece el icono, está en el desplegable `^` de la bandeja; arrástralo a
   la barra si lo quieres siempre a la vista.
3. Selecciona una pregunta con el ratón y suelta.

Atajos: `Ctrl+Alt+M` pausa (`Ctrl+Alt+P` si está ocupado) y `Ctrl+Alt+Q` cierra.

## Notas

- Sin firma de código, Windows SmartScreen puede avisar la primera vez.
- El instalador no incluye el modelo: la respuesta la genera el opencode que ya
  tengas configurado.
- Al cambiar el nombre, la configuración se muda a `%APPDATA%\visillo`. La
  carpeta antigua `%APPDATA%\respuesta-rapida` se puede borrar.
- Código y documentación: https://github.com/Schnoxz/visillo
