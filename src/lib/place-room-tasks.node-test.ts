import assert from "node:assert/strict";
import { test } from "node:test";
import { tasksFromSummaries } from "./place-room-tasks.ts";

test("a room summary becomes local tasks, and a thread with no first line is left out", () => {
  assert.deepEqual(tasksFromSummaries([
    { threadId: "cloud:t1", first: { text: "  hello\nthere  ", at: 10 }, lastReplyAt: 12 },
    { threadId: "cloud:t2", first: null, lastReplyAt: null },
  ]), [
    { threadId: "cloud:t1", title: "hello there", createdAt: 10, updatedAt: 12, lastThreadOrderAt: 12 },
  ]);
});
