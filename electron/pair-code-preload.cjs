const { contextBridge, ipcRenderer } = require("electron");

// The pairing window's only bridge: submit pasted text, or close. It sees no other app bridge, credentials or files.
contextBridge.exposeInMainWorld("pairCode", {
  submit: (text) => ipcRenderer.send("pair-code:submit", text),
  close: () => ipcRenderer.send("pair-code:close"),
});
