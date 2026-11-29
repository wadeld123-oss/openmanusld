import assert from "node:assert/strict";
import { test } from "node:test";

import { staysOnDesktop } from "./home-window.mjs";
import { botRow, placeGroups } from "./places-together.mjs";

test("a failure stays on this computer's desktop and still opens the home screen from anywhere else", () => {
  const origin = "http://127.0.0.1:28799";
  assert.equal(staysOnDesktop(`${origin}/`, origin), true);
  assert.equal(staysOnDesktop(`${origin}/?desktop-settings=1`, origin), true);
  assert.equal(staysOnDesktop(`${origin}/home`, origin), false);
  assert.equal(staysOnDesktop("http://192.168.8.13:8899/", origin), false);
  assert.equal(staysOnDesktop("about:blank", origin), false);
});

test("rooms are read from the bot list or from the room list, and a room without a name is dropped", () => {
  assert.deepEqual(placeGroups({ groups: [{ id: "room", threadId: "t1", name: "Design", section: "Design", dm: false, unread: true }, { id: "nope" }] }), [
    { id: "room", threadId: "t1", name: "Design", section: "Design", unread: true },
  ]);
  assert.deepEqual(placeGroups([{ id: "dm1", threadId: "t2", name: "Notes", dm: true }]), [
    { id: "dm1", threadId: "t2", name: "Notes", dm: true },
  ]);
  assert.deepEqual(placeGroups({ bots: [] }), []);
  assert.deepEqual(placeGroups({ groups: [{ id: "room", threadId: "t1", name: "Design", memberIds: ["scout", "bad id", "scout"], farMembers: [{ id: "lin", name: "Lin", place: "Mac", state: "ok" }, { id: "x" }] }] }), [
    { id: "room", threadId: "t1", name: "Design", memberIds: ["scout"], farMembers: [{ id: "lin", name: "Lin", place: "Mac", state: "ok" }] },
  ]);
  assert.deepEqual(placeGroups({ groups: [{ id: "room", threadId: "t1", name: "Design", tasks: [
    { threadId: "t9", title: "你好", createdAt: 10, updatedAt: 12 },
    { title: "x" },
  ] }] }), [
    { id: "room", threadId: "t1", name: "Design", tasks: [{ threadId: "t9", title: "你好", createdAt: 10, updatedAt: 12, lastThreadOrderAt: 12 }] },
  ]);
});

test("a bot row keeps a thread id from the main thread, and the model that bot named", () => {
  assert.equal(botRow({ id: "no-thread", name: "X" }, "cloud"), null);
  const row = botRow({ id: "scout", name: "Scout", mainThreadId: "t9", section: "Design", modelSelection: { instanceId: "claude", model: "sonnet" } }, "cloud");
  assert.equal(row.threadId, "t9");
  assert.equal(row.section, "Design");
  assert.equal(row.instanceId, "claude");
  assert.equal(row.model, "sonnet");
  assert.equal(botRow({ id: "ok", name: "Ok", threadId: "t1" }, "cloud").threadId, "t1");
});
