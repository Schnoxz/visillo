const { contextBridge, ipcRenderer } = require("electron")

contextBridge.exposeInMainWorld("overlayApi", {
  onShow: (callback) => ipcRenderer.on("overlay:show", (_evento, datos) => callback(datos)),
})
