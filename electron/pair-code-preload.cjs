const { contextBridge, ipcRenderer } = require("electron");

// The pairing window's only bridge: submit pasted text, or close. It sees no other app bridge, credentials or files.
// The submit channel is bound to this window's nonce, passed by the main process as an additional renderer argument,
// so it must match the `pair-code:submit:${nonce}` listener registered in pair-code.mjs. The nonce never reaches the page.
const nonce = process.argv.find((arg) => arg.startsWith("--omb-pair-code-nonce="))?.slice("--omb-pair-code-nonce=".length) ?? "";
contextBridge.exposeInMainWorld("pairCode", {
  submit: (text) => ipcRenderer.send(`pair-code:submit:${nonce}`, text),
  close: () => ipcRenderer.send("pair-code:close"),
});
