const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktopBridge", {
  openCloud: (address) => ipcRenderer.invoke("app:cloud", address),
  saveExport: (title, filename, data) => ipcRenderer.invoke("app:save-export", { title, filename, data }),
  notify: (payload) => {
    const safe = {
      title: String(payload?.title || "").slice(0, 120),
      body: String(payload?.body || "").slice(0, 500)
    };
    ipcRenderer.send("app:notify", safe);
  }
});
