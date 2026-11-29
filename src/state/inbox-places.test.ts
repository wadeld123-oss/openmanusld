import { afterEach, expect, it, vi } from "vitest";
import { intoPlace } from "../../shared/place-ids";
import { approvalRow, inboxView } from "@/testing/inbox-fixture";
import { answerThread } from "@/components/inbox/inbox-view";
import { api } from "./api";
import { currentInbox, doneInboxRow, markAllInboxRead, refreshInbox, replyToInboxRow, setInboxView } from "./inbox";

vi.mock("./api", () => ({ api: vi.fn() }));
afterEach(() => { setInboxView(null); vi.unstubAllGlobals(); vi.resetAllMocks(); });
const local = inboxView([approvalRow]);
const cloud = "/api/places/cloud/inbox";
function fixture(team: boolean) {
  const openInPlace = vi.fn(async () => ({ ok: true }));
  const state = async () => ({ on: true, here: "computer", other: { bots: [{ id: "member" }] } });
  vi.stubGlobal("window", { ogb: { placesTogether: { state, openInPlace } } });
  const row = { ...approvalRow, origin: { ...approvalRow.origin!, groupId: "room" } };
  const remote = intoPlace({ ...inboxView([row]), botId: team ? "chief" : null, threadId: team ? "inbox" : null });
  vi.mocked(api).mockImplementation(async (path) => path.startsWith(cloud) ? remote : local);
  return { remote, openInPlace };
}

it.each([true, false])("routes overlapping rows to their own inbox (remote team %s)", async (team) => {
  fixture(team);
  await refreshInbox();
  const rows = currentInbox()!.rows;
  expect(rows.map((row) => row.id)).toEqual([approvalRow.id, "cloud:" + approvalRow.id]);
  const remote = rows[1]!;
  expect(remote.card?.requestId).toBe(approvalRow.card?.requestId);
  expect(answerThread(currentInbox(), remote)).toBe(team ? "cloud:inbox" : "cloud:rep-main");
  await replyToInboxRow(local, remote, "reply");
  const [path, init] = vi.mocked(api).mock.calls.find(([, options]) => options?.body)!;
  expect(path).toBe(team ? "/api/bots/cloud:chief/messages" : "/api/groups/cloud:room/messages");
  expect(JSON.parse(String(init?.body))).toMatchObject({ threadId: team ? "cloud:inbox" : "cloud:rep-main", replyToId: approvalRow.id });
  expect(api).toHaveBeenCalledWith(cloud + "/" + approvalRow.id + "/read", expect.anything());
  doneInboxRow(remote);
  expect(api).toHaveBeenCalledWith(cloud + "/" + approvalRow.id + "/done", expect.anything());
  await refreshInbox();
});

it("retains local rows during remote failure and initializes a closed session on recovery", async () => {
  const { remote, openInPlace } = fixture(true);
  let closed = false;
  vi.mocked(api).mockImplementation(async (path) => {
    if (path !== cloud) return local;
    if (openInPlace.mock.calls.length) return remote;
    throw { body: { code: closed ? "place_closed" : "place_offline" } };
  });
  await refreshInbox();
  expect(currentInbox()?.rows).toEqual(local.rows);
  closed = true;
  await refreshInbox();
  expect(openInPlace).toHaveBeenCalledWith("member", false);
  expect(currentInbox()?.rows).toHaveLength(2);
});

it("marks each source independently and reconciles its unread rows after recovery", async () => {
  const { remote } = fixture(true);
  await refreshInbox();
  const readLocal = inboxView([{ ...approvalRow, unread: false }]);
  vi.mocked(api).mockImplementation(async (path) => {
    if (path.startsWith(cloud)) throw new Error("offline");
    return readLocal;
  });
  markAllInboxRead();
  await refreshInbox();
  for (const path of ["/api/inbox/read-all", cloud + "/read-all"]) {
    expect(api).toHaveBeenCalledWith(path, expect.objectContaining({ method: "POST" }));
  }
  expect(currentInbox()?.rows.map((row) => row.unread)).toEqual([false, true]);
  vi.mocked(api).mockImplementation(async (path) => path === cloud
    ? { ...(remote as typeof local), rows: [{ ...approvalRow, unread: false }] } : readLocal);
  await refreshInbox();
  expect(currentInbox()?.rows.map((row) => row.unread)).toEqual([false, false]);
});
