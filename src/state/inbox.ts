// The person's inbox as the sidebar's row, its panel and a team's card in the chat show it. One copy of the server's list,
// read again whenever what it depends on changes, and the panel's own place (open, the line read). A server older than this
// page has none off a team: it answers 404, and the sidebar falls back to what it showed before.
import { useEffect, useSyncExternalStore } from "react";
import type { InboxRow, InboxView } from "../../shared/inbox";
import { isPlaceId, ownId, placeId } from "../../shared/place-ids";
import { api } from "./api";
import { randomUuid } from "../lib/random-uuid";

type InboxTaskLike = { threadId: string; inbox?: true; openAsks?: number; inboxChangedAt?: number };

/** What the list depends on, from the person's own inbox task; null when they have none. */
export function inboxVersion(bots: ReadonlyArray<{ id: string; tasks?: readonly InboxTaskLike[] }>): string | null {
  const versions = bots.flatMap((bot) => (bot.tasks ?? []).filter((task) => task.inbox)
    .map((task) => `${bot.id}:${task.threadId}:${task.inboxChangedAt ?? 0}:${task.openAsks ?? 0}`));
  return versions.length ? versions.sort().join("|") : null;
}

function store<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: T) { value = next; for (const listener of listeners) listener(); },
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}

const list = store<InboxView | null>(null);
export const currentInbox = list.get;
export const useInboxView = (): InboxView | null => useSyncExternalStore(list.subscribe, list.get, list.get);
const hasList = () => list.get() !== null;
export const useInboxReady = (): boolean => useSyncExternalStore(list.subscribe, hasList, hasList);

export type InboxSupport = "unknown" | "yes" | "no";
const support = store<InboxSupport>("unknown");
export const useInboxSupport = (): InboxSupport => useSyncExternalStore(support.subscribe, support.get, support.get);
/** Tests and previews say what the server does. */
export const setInboxSupport = support.set;
/** Tests and previews show a list of their own. */
type Source = "local" | "cloud";
const sources: Source[] = ["local", "cloud"];
const views: Record<Source, InboxView | null> = { local: null, cloud: null };
const shown = { local: 0, cloud: 0 };
let sent = 0;
const failures = store<Source[]>([]);
export const useInboxFailures = () => useSyncExternalStore(failures.subscribe, failures.get, failures.get);
function failed(source: Source, value: boolean) {
  const next = failures.get().filter((one) => one !== source);
  if (value) next.push(source);
  failures.set(next);
}
const sourceOf = (id: string): Source => isPlaceId(id) ? "cloud" : "local";
const base = (source: Source) => source === "cloud" ? "/api/places/cloud/inbox" : "/api/inbox";
export const inboxAt = (threadId: string) => sources.map((source) => views[source]).find((view) => view?.threadId === threadId);
export const inboxForRow = <T extends Pick<InboxView, "threadId"> | null>(view: T, row: Pick<InboxRow, "id">) =>
  isPlaceId(row.id) ? views.cloud : view;
function publish() {
  const first = views.local ?? views.cloud;
  list.set(first && { ...first, rows: sources.flatMap((source) => views[source]?.rows ?? []).sort((a, b) => b.at - a.at) });
  if (first) support.set("yes");
}
export const setInboxView = (view: InboxView | null): void => {
  views.local = view;
  views.cloud = null;
  failures.set([]);
  list.set(view);
  support.set(view ? "yes" : "unknown");
};
function show(seq: number, source: Source, view: InboxView | null) {
  if (seq < shown[source]) return;
  shown[source] = seq;
  views[source] = source === "cloud" && view ? { ...view, rows: view.rows.map((row) => ({ ...row, id: placeId(row.id) })) } : view;
  publish();
}
async function loadSource(source: Source, seq: number) {
  try {
    const read = () => api<InboxView>(base(source), { background: true });
    let view: InboxView;
    if (source === "cloud") {
      const page = typeof window === "undefined" || window.ogb?.remoteClient?.active ? undefined : window.ogb?.placesTogether;
      const state = await page?.state?.();
      if (!page?.openInPlace || !state?.on || state.here !== "computer") {
        show(seq, source, null);
        failed(source, false);
        return;
      }
      try { view = await read(); }
      catch (error) {
        const code = (error as { body?: { code?: string } }).body?.code;
        const bot = state.other?.bots[0];
        if (!bot || (code !== "place_closed" && code !== "place_signin") || !(await page.openInPlace(bot.id, code === "place_signin")).ok) throw error;
        view = await read();
      }
    } else view = await read();
    if (!Array.isArray(view?.rows)) throw new Error("Invalid inbox");
    show(seq, source, view);
    failed(source, false);
  } catch (error) {
    if (seq < shown[source]) return;
    if (source === "local" && (error as { status?: number }).status === 404) {
      show(seq, source, null);
      if (!views.cloud) support.set("no");
    } else failed(source, true);
  }
}

const reading: Record<Source, Promise<void> | null> = { local: null, cloud: null };
const readAgain: Record<Source, boolean> = { local: false, cloud: false };
function refreshSource(source: Source): Promise<void> {
  const pending = reading[source];
  if (pending) { readAgain[source] = true; return pending; }
  const next = (async () => {
    try {
      do {
        readAgain[source] = false;
        await loadSource(source, ++sent);
      } while (readAgain[source]);
    } finally {
      reading[source] = null;
    }
  })();
  reading[source] = next;
  return next;
}
/** Each source catches up independently, so a slow remote read never holds local changes. */
export async function refreshInbox(): Promise<void> {
  await Promise.all(sources.map(refreshSource));
}

/** Keeps the list in step with what it depends on, and catches up when the window comes back. A server without an inbox is
 * not asked again. */
export function useInboxLoader(version: string): void {
  useEffect(() => {
    if (support.get() !== "no" || window.ogb?.placesTogether) void refreshInbox();
  }, [version]);
  useEffect(() => {
    const again = () => { if (support.get() !== "no" || window.ogb?.placesTogether) void refreshInbox(); };
    window.addEventListener("focus", again);
    const tick = window.setInterval(() => { if (!document.hidden) again(); }, 30_000);
    window.addEventListener("online", again);
    return () => {
      window.clearInterval(tick);
      window.removeEventListener("focus", again);
      window.removeEventListener("online", again);
    };
  }, []);
}

const patchRow = (id: string, patch: Partial<InboxRow>) => {
  const source = sourceOf(id);
  shown[source] = ++sent;
  const view = views[source];
  if (view) {
    views[source] = { ...view, rows: view.rows.map((row) => row.id === id ? { ...row, ...patch } : row) };
    publish();
  }
};

/** Tells the server; if it can't be told, the row goes back to how it was (`undo`) and the list is read again. */
async function mark(id: string, what: "read" | "unread" | "done", undo: Partial<InboxRow>): Promise<void> {
  const seq = ++sent;
  const source = sourceOf(id);
  const view = await api<InboxView>(`${base(source)}/${encodeURIComponent(ownId(id))}/${what}`, { method: "POST", background: true }).catch(() => null);
  if (view && Array.isArray(view.rows)) return show(seq, source, view);
  if (seq < shown[source]) return;
  patchRow(id, undo);
  void refreshInbox();
}

/** The person read a line: it is no longer bold. */
export function readInboxRow(row: Pick<InboxRow, "id" | "unread">): void {
  if (!row.unread) return;
  patchRow(row.id, { unread: false });
  void mark(row.id, "read", { unread: true });
}

/** The person wants a line they read to stay new: it is bold again, and counted again where it counts. */
export function unreadInboxRow(row: Pick<InboxRow, "id">): void {
  patchRow(row.id, { unread: true });
  void mark(row.id, "unread", { unread: false });
}

const marking = store(false);
export const useInboxMarkingAll = (): boolean => useSyncExternalStore(marking.subscribe, marking.get, marking.get);

/** The person read every line: none is bold, and no ask is answered or moves tab. */
export function markAllInboxRead(): void {
  if (marking.get()) return;
  marking.set(true);
  void Promise.all(sources.filter((source) => views[source]?.rows.some((row) => row.unread)).map(async (source) => {
    const before = views[source]!;
    const seq = ++sent;
    shown[source] = seq;
    views[source] = { ...before, rows: before.rows.map((row) => ({ ...row, unread: false })) };
    publish();
    try {
      const next = await api<InboxView>(base(source) + "/read-all", { method: "POST", background: true });
      show(seq, source, next);
    } catch {
      if (shown[source] === seq) {
        views[source] = before;
        publish();
        failed(source, true);
      }
      void refreshSource(source);
    }
  })).finally(() => marking.set(false));
}

/** An ask the person just answered here: it leaves the list at once, before the server's next read says so. */
export const settleInboxRow = (row: Pick<InboxRow, "id">): void => patchRow(row.id, { tab: "done", unread: false });

/** The person is done with a line of news: it moves to Done. */
export function doneInboxRow(row: Pick<InboxRow, "id">): void {
  const before = list.get()?.rows.find((one) => one.id === row.id);
  patchRow(row.id, { tab: "done", unread: false });
  void mark(row.id, "done", before ? { tab: before.tab, unread: before.unread } : {});
}

/** A reply to a line of news that waits on one: it goes back where the line came from, as a Reply in the chat does. */
export async function replyToInboxRow(view: Pick<InboxView, "botId" | "threadId">, row: Pick<InboxRow, "id" | "origin" | "unread">, text: string): Promise<void> {
  const target = inboxForRow(view, row);
  if (!target) throw new Error("Inbox unavailable");
  const origin = target.threadId ? null : row.origin;
  const path = origin?.groupId ? `/api/groups/${isPlaceId(row.id) ? placeId(origin.groupId) : origin.groupId}/messages` : `/api/bots/${origin?.botId ?? target.botId}/messages`;
  await api(path, { method: "POST", body: JSON.stringify({ text, threadId: origin?.threadId ?? target.threadId, replyToId: ownId(row.id), sendId: randomUuid() }) });
  readInboxRow(row);
  void refreshInbox();
}

export interface InboxPanelState { open: boolean; reading: string | null; wide?: boolean }
const panel = store<InboxPanelState>({ open: false, reading: null });
export const useInboxPanel = (): InboxPanelState => useSyncExternalStore(panel.subscribe, panel.get, panel.get);
export const currentInboxPanel = panel.get;

/** Opens the inbox in the right panel: its list, or straight on one line. */
export function openInbox(at: { reading?: string } = {}): void {
  panel.set({ ...panel.get(), open: true, reading: at.reading ?? null });
  void refreshInbox();
}
export const closeInbox = (): void => panel.set({ ...panel.get(), open: false, reading: null });
export const readInboxLine = (id: string | null): void => panel.set({ ...panel.get(), reading: id });
/** The panel at its usual width or wider, for a long message. */
export const widenInbox = (wide: boolean): void => panel.set({ ...panel.get(), wide });
