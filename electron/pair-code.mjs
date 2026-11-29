// The one native text input this app has: a small, sandboxed window that asks the person to paste a one-time pairing code
// (started on the self-hosted machine). It replaces the browser window's own `window.prompt`, so the paste happens in a
// controlled local page that runs only this app's script, never Node, and the code goes nowhere except the single exchange
// that follows it. One prompt at a time; each expects a fresh nonce so an older page can never answer a newer ask.
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";

const attribute = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");

export function pairCodeHtml({ origin, name }) {
  const title = name || origin;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><title>${attribute(title)}</title><style>
  :root{color-scheme:light dark}body{margin:0;padding:22px 24px;font:13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;color:#1d1d1f}@media(prefers-color-scheme:dark){body{color:#f5f5f7}}
  h1{margin:0 0 10px;font-size:15px;font-weight:600}
  p{margin:0 0 14px;color:#6e6e73}@media(prefers-color-scheme:dark){p{color:#a1a1a6}}
  input{width:100%;box-sizing:border-box;padding:8px 10px;font:inherit;border:1px solid #8e8e93;border-radius:8px;background:transparent}
  .row{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}
  button{font:inherit;padding:7px 14px;border-radius:8px;border:1px solid #8e8e93;background:transparent;cursor:pointer}
  button[type=submit]{border-color:transparent;background:#1686ff;color:#fff}
  </style></head><body><h1>${attribute(title)}</h1><p>Paste the one-time pairing code from this machine (empty cancels). It is used for this single exchange and never saved.</p>
  <form id="f"><input id="code" autocomplete="off" spellcheck="false" aria-label="Pairing code"><div class="row"><button type="button" onclick="window.pairCode.close()">Cancel</button><button type="submit">Pair</button></div></form>
  <script>document.getElementById('f').addEventListener('submit',e=>{e.preventDefault();window.pairCode.submit(document.getElementById('code').value)})</script></body></html>`;
}

/** One pairing prompt at a time. `ask({ origin, name }, signal)` resolves { code } or null (cancelled / closed). */
export function createPairCodePrompt({ BrowserWindow, ipcMain, icon }) {
  let open = null;

  const ask = ({ origin, name }, signal) => new Promise((resolve) => {
    if (open && !open.win.isDestroyed()) { open.win.close(); }
    const nonce = randomBytes(16).toString("hex");
    const channel = `pair-code:submit:${nonce}`;
    let settled = false;

    const win = new BrowserWindow({
      width: 440, height: 250, resizable: false, maximizable: false, fullscreenable: false,
      show: false, icon, autoHideMenuBar: true, title: name || origin,
      webPreferences: {
        contextIsolation: true, sandbox: true, nodeIntegration: false,
        preload: fileURLToPath(new URL("./pair-code-preload.cjs", import.meta.url)),
        additionalArguments: [`--omb-pair-code-nonce=${nonce}`],
      },
    });
    win.setMenu(null);
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (event) => event.preventDefault());

    const settle = (value) => {
      if (settled) return;
      settled = true;
      ipcMain.removeListener(channel, onCode);
      ipcMain.removeListener("pair-code:close", onCloseIpc);
      signal?.removeEventListener("abort", abort);
      if (open && open.win === win) open = null;
      if (!win.isDestroyed()) win.destroy();
      resolve(value);
    };
    const liveSender = (event) => {
      if (settled || win.isDestroyed()) return false;
      try { return event.sender === win.webContents; } catch { return false; }
    };
    const onCode = (event, raw) => {
      if (!liveSender(event)) return;
      const trimmed = typeof raw === "string" ? raw.trim() : "";
      settle(trimmed ? { code: trimmed } : null);
    };
    const onClose = () => {
      if (open && open.win === win) open = null;
      if (!settled) settle(null);
    };

    ipcMain.on(channel, onCode);
    const onCloseIpc = (event) => {
      if (liveSender(event)) onClose();
    };
    const abort = () => onClose();
    ipcMain.on("pair-code:close", onCloseIpc);
    win.on("closed", onClose);
    open = { win, onCloseIpc };

    if (signal) {
      if (signal.aborted) { abort(); return; }
      signal.addEventListener("abort", abort, { once: true });
    }

    win.once("ready-to-show", () => { if (!win.isDestroyed() && !settled) { win.show(); win.focus(); } });
    void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(pairCodeHtml({ origin, name }))}`);
  });

  return { ask, close: () => { if (open && !open.win.isDestroyed()) open.win.close(); } };
}
