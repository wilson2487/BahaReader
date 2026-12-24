const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("readerBridge", {
  getState: () => ipcRenderer.invoke("reader:get-state"),
  saveUiState: state => ipcRenderer.invoke("reader:save-ui-state", state),
  openExternal: url => ipcRenderer.invoke("reader:open-external", url),
  copyText: text => ipcRenderer.invoke("reader:copy-text", text),
  setReminder: minutes => ipcRenderer.invoke("reader:set-reminder", minutes),
  onCollapseSidebar: callback => {
    if (typeof callback !== "function") return () => {};
    const listener = () => callback();
    ipcRenderer.on("tray:collapse-sidebar", listener);
    return () => ipcRenderer.removeListener("tray:collapse-sidebar", listener);
  }
});
