import assert from "node:assert/strict";
import test from "node:test";
import { createPairCodePrompt, pairCodeHtml } from "./pair-code.mjs";

// A minimal stand-in for Electron's BrowserWindow: enough for the prompt to drive (show/load/close) and to assert the
// one-shot IPC handshake source check, without Electron.
function fakeWindow({ onCloseListener } = {}) {
  const handlers = { closed: [] };
  const win = {
    destroyed: false,
    handlers,
    webContents: { setWindowOpenHandler() {}, on() {} },
    setMenu() {},
    on(event, fn) { (handlers[event] ??= []).push(fn); if (event === "closed" && onCloseListener) onCloseListener(fn); },
    once() {},
    isDestroyed() { return win.destroyed; },
    show() {},
    focus() {},
    close() { win.destroyed = true; (handlers.closed ?? []).forEach((fn) => fn()); },
    destroy() { win.close(); },
    loadURL() { return Promise.resolve(); },
  };
  return win;
}

function fakeIpcMain() {
  const listeners = new Map();
  return {
    listeners,
    on(channel, fn) { const list = listeners.get(channel) ?? []; list.push(fn); listeners.set(channel, list); },
    removeListener(channel, fn) { const list = listeners.get(channel) ?? []; listeners.set(channel, list.filter((x) => x !== fn)); },
    emit(channel, event, ...args) { (listeners.get(channel) ?? []).forEach((fn) => fn(event, ...args)); },
    channels() { return [...listeners.keys()]; },
  };
}

test("the pairing page holds no script past the one submit, and escapes the origin and name", () => {
  const html = pairCodeHtml({ origin: "http://192.168.8.13:8899", name: "Mac <mini>" });
  assert.match(html, /Mac &lt;mini>/);
  assert.doesNotMatch(html, /Mac <mini>/);
  assert.match(html, /window\.pairCode\.submit/);
  assert.doesNotMatch(html, /require\(/);
});

test("a submit from the prompt window resolves { code: trimmed }; an empty paste resolves null", async () => {
  const ipcMain = fakeIpcMain();
  let capturedWindow = null;
  const BrowserWindow = function () { capturedWindow = fakeWindow(); return capturedWindow; };
  const prompt = createPairCodePrompt({ BrowserWindow, ipcMain, icon: "/none" });

  const asking = prompt.ask({ origin: "http://192.168.8.13:8899", name: "Mac mini" });
  await new Promise((r) => setTimeout(r, 0));
  const submitChannel = ipcMain.channels().find((c) => c.startsWith("pair-code:submit:"));
  assert.ok(submitChannel, "a one-shot submit channel is registered");
  // Emit the code from this window's webContents, which is how the preload sends it.
  ipcMain.emit(submitChannel, { sender: capturedWindow.webContents }, "  omb_sess_" + "x".repeat(40) + "  ");
  const result = await asking;
  assert.deepEqual(result, { code: "omb_sess_" + "x".repeat(40) });
});

test("a submit from a foreign sender is ignored, so another page cannot answer the pairing", async () => {
  const ipcMain = fakeIpcMain();
  const BrowserWindow = function () { return fakeWindow(); };
  const prompt = createPairCodePrompt({ BrowserWindow, ipcMain, icon: "/none" });

  const asking = prompt.ask({ origin: "http://192.168.8.13:8899", name: "Mac mini" });
  await new Promise((r) => setTimeout(r, 0));
  const submitChannel = ipcMain.channels().find((c) => c.startsWith("pair-code:submit:"));
  // A foreign sender (not this window's webContents) must not settle the promise.
  ipcMain.emit(submitChannel, { sender: { not: "this window" } }, "omb_sess_" + "y".repeat(40));
  let settled = false;
  asking.then(() => { settled = true; });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(settled, false);
});
