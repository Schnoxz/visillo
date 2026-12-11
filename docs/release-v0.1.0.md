Instalador para Windows de respuesta-rápida.

Selecciona texto en cualquier aplicación y la respuesta aparece justo debajo,
en gris y sin ventanas encima del contenido.

## Qué incluye

- Instalador por usuario (no pide administrador).
- Acceso directo en el escritorio y en el menú de inicio.
- Icono en la bandeja del sistema, con menú para pausar, arrancar con Windows y
  salir.
- Guardián que relanza la app si se cierra por un error.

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
- Código y documentación: https://github.com/Schnoxz/respuesta-rapida
