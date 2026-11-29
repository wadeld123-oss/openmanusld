import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createPairCodePrompt, pairCodeHtml } from "./pair-code.mjs";



// A minimal stand-in for Electron's BrowserWindow: enough for the prompt to drive (show/load/close) and to assert the
// one-shot IPC handshake source check, without Electron.
function fakeWindow(options = {}, { onCloseListener } = {}) {
  const handlers = { closed: [] };
  const win = {
    destroyed: false,
    handlers,
    options,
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
    removeListener(channel, fn) { const list = (listeners.get(channel) ?? []).filter((x) => x !== fn); if (list.length) listeners.set(channel, list); else listeners.delete(channel); },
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

test("the window carries the nonce via additionalArguments, matching the registered submit channel", async () => {
  const ipcMain = fakeIpcMain();
  let capturedWindow = null;
  const BrowserWindow = function (opts) { capturedWindow = fakeWindow(opts); return capturedWindow; };
  const prompt = createPairCodePrompt({ BrowserWindow, ipcMain, icon: "/none" });

  const asking = prompt.ask({ origin: "http://192.168.8.13:8899", name: "Mac mini" });
  await new Promise((r) => setTimeout(r, 0));
  // What the preload reads: process.argv carries the nonce the main process generated for this ask.
  const arg = (capturedWindow.options?.webPreferences?.additionalArguments ?? []).find((a) => a.startsWith("--omb-pair-code-nonce="));
  assert.ok(arg, "additionalArguments carries the nonce flag");
  const nonce = arg.slice("--omb-pair-code-nonce=".length);
  assert.ok(nonce.length >= 32, "the nonce is a fresh random value");
  assert.ok(ipcMain.channels().includes(`pair-code:submit:${nonce}`), "the listener is bound to that exact nonce");
  assert.ok(ipcMain.channels().includes("pair-code:close"), "the close channel stays shared and sender-checked");
  ipcMain.emit(`pair-code:submit:${nonce}`, { sender: capturedWindow.webContents }, "omb_sess_" + "z".repeat(40));
  assert.deepEqual(await asking, { code: "omb_sess_" + "z".repeat(40) });
});

test("an empty paste resolves null, and so does closing the window without pasting", async () => {
  const ipcMain = fakeIpcMain();
  let capturedWindow = null;
  const BrowserWindow = function (opts) { capturedWindow = fakeWindow(opts); return capturedWindow; };
  const prompt = createPairCodePrompt({ BrowserWindow, ipcMain, icon: "/none" });

  // Empty paste: the preload sends the trimmed-empty text, the ask settles null.
  const first = prompt.ask({ origin: "http://192.168.8.13:8899", name: "Mac mini" });
  await new Promise((r) => setTimeout(r, 0));
  const channel1 = ipcMain.channels().find((c) => c.startsWith("pair-code:submit:"));
  ipcMain.emit(channel1, { sender: capturedWindow.webContents }, "   ");
  assert.equal(await first, null);

  // Cancel by closing: the second ask is torn down by "closed" before any code arrives.
  const second = prompt.ask({ origin: "http://192.168.8.13:8899", name: "Mac mini" });
  await new Promise((r) => setTimeout(r, 0));
  const arg2 = (capturedWindow.options?.webPreferences?.additionalArguments ?? []).find((a) => a.startsWith("--omb-pair-code-nonce="));
  assert.ok(arg2, "the second ask carries its own nonce");
  assert.ok(ipcMain.channels().includes(`pair-code:submit:${arg2.slice("--omb-pair-code-nonce=".length)}`), "the second nonce channel is live");
  assert.notEqual(arg2.slice("--omb-pair-code-nonce=".length), channel1.slice("pair-code:submit:".length), "each ask gets a fresh nonce channel");
  capturedWindow.close();
  assert.equal(await second, null);
});

test("a submit on a stale nonce channel never settles; the fresh channel still does", async () => {
  const ipcMain = fakeIpcMain();
  let capturedWindow = null;
  const BrowserWindow = function () { capturedWindow = fakeWindow(); return capturedWindow; };
  const prompt = createPairCodePrompt({ BrowserWindow, ipcMain, icon: "/none" });

  const asking = prompt.ask({ origin: "http://192.168.8.13:8899", name: "Mac mini" });
  await new Promise((r) => setTimeout(r, 0));
  const fresh = ipcMain.channels().find((c) => c.startsWith("pair-code:submit:"));
  const stale = fresh.replace(/[^:]+$/, "stale0nonce");
  // A page replaying an older nonce (or guessing one) hits a channel nobody listens on.
  ipcMain.emit(stale, { sender: capturedWindow.webContents }, "omb_sess_" + "w".repeat(40));
  let settled = false;
  asking.then(() => { settled = true; });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(settled, false, "the stale nonce cannot answer");
  ipcMain.emit(fresh, { sender: capturedWindow.webContents }, "omb_sess_" + "w".repeat(40));
  assert.deepEqual(await asking, { code: "omb_sess_" + "w".repeat(40) });
});

 test("repeated cancel and submit then cancel remove IPC and abort listeners", async () => {
  const ipcMain = fakeIpcMain();
  let win;
  const BrowserWindow = function (opts) { win = fakeWindow(opts); return win; };
  const prompt = createPairCodePrompt({ BrowserWindow, ipcMain });
  for (const mode of ["cancel", "cancel", "submit", "cancel", "abort", "closed"]) {
    const listeners = new Set();
    const signal = {
      aborted: false,
      addEventListener(type, fn) { listeners.add(fn); },
      removeEventListener(type, fn) { listeners.delete(fn); },
    };
    const pending = prompt.ask({ origin: "http://localhost" }, signal);
    const current = win;
    ipcMain.emit("pair-code:close", { sender: {} });
    assert.equal(current.isDestroyed(), false);
    if (mode === "submit") {
      ipcMain.emit(ipcMain.channels().find(c => c.startsWith("pair-code:submit:")), { sender: current.webContents }, "test-code");
    } else if (mode === "abort") {
      for (const fn of [...listeners]) fn();
    } else if (mode === "closed") {
      current.close();
    } else {
      ipcMain.emit("pair-code:close", { sender: current.webContents });
    }
    assert.deepEqual(await pending, mode === "submit" ? { code: "test-code" } : null);
    assert.deepEqual(ipcMain.channels(), []);
    assert.equal(listeners.size, 0);
    Object.defineProperty(current, "webContents", { get() { throw new Error("destroyed window accessed"); } });
    ipcMain.emit("pair-code:close", { sender: {} });
  }
});

// Execute the actual shipped preload rather than manually guessing its IPC channel.
test("real preload submits to the prompt listener and closes through the exposed bridge", async () => {
  const source = readFileSync(new URL("./pair-code-preload.cjs", import.meta.url), "utf8");
  for (const action of ["submit", "close"]) {
    const ipcMain = fakeIpcMain();
    let win;
    const BrowserWindow = function (opts) { win = fakeWindow(opts); return win; };
    const prompt = createPairCodePrompt({ BrowserWindow, ipcMain });
    const pending = prompt.ask({ origin: "http://localhost" });
    let bridge;
    const sent = [];
    runInNewContext(source, {
      process: { argv: ["electron", ...win.options.webPreferences.additionalArguments] },
      require(name) {
        assert.equal(name, "electron");
        return {
          contextBridge: { exposeInMainWorld(key, value) { assert.equal(key, "pairCode"); bridge = value; } },
          ipcRenderer: { send(channel, ...args) {
            sent.push(channel);
            ipcMain.emit(channel, { sender: win.webContents }, ...args);
          } },
        };
      },
    });
    if (action === "submit") bridge.submit("  test-pair-code  ");
    else bridge.close();
    assert.equal(win.isDestroyed(), true, "actual preload must reach the main listener synchronously");
    assert.deepEqual(await pending, action === "submit" ? { code: "test-pair-code" } : null);
    assert.equal(sent.length, 1);
    assert.deepEqual(ipcMain.channels(), []);
  }
});
