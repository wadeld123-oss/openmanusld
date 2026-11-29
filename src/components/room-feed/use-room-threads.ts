import { useEffect, useMemo, useRef, useState } from "react";
import type { RoomThreadSummariesResponse, RoomThreadSummary } from "../../../shared/room-threads";
import { api, type Group, type GroupTask } from "@/state/store";
import { useStoreDispatch } from "@/state/store-select";
import { isPlaceId } from "@/lib/place-chat";
import { tasksFromSummaries } from "@/lib/place-room-tasks";

/** A live line in a thread that is not on screen only moves its task's stamps, so the feed asks again once they settle. */
const SETTLE_MS = 400;

export interface FeedThread {
  task: GroupTask;
  summary: RoomThreadSummary & { first: NonNullable<RoomThreadSummary["first"]> };
}

/** The room's threads that have a first line, oldest first, so the newest sits at the foot of the feed and a thread
 * stays in its place when a reply comes in. Archived ones only when asked for. */
export function feedThreads(tasks: readonly GroupTask[], summaries: readonly RoomThreadSummary[], archived = false): FeedThread[] {
  const byThread = new Map(tasks.filter((task) => archived || task.archivedAt === undefined).map((task) => [task.threadId, task]));
  return summaries.flatMap((summary) => {
    const task = byThread.get(summary.threadId);
    return task && summary.first ? [{ task, summary: summary as FeedThread["summary"] }] : [];
  }).sort((a, b) => a.summary.first.at - b.summary.first.at || a.task.createdAt - b.task.createdAt);
}

const stamps = (tasks: readonly GroupTask[] | undefined) =>
  (tasks ?? []).map((task) => `${task.threadId}:${task.updatedAt ?? ""}:${task.lastThreadOrderAt ?? ""}:${task.archivedAt ?? ""}`).join("|");

/** The room's thread summaries, asked again whenever one of its threads moves; the last answer stays on screen while
 * the next is on its way, and an answer for an older ask is dropped. */
export function useRoomThreads(group: Pick<Group, "id" | "tasks">, archived = false) {
  const dispatch = useStoreDispatch();
  const [answer, setAnswer] = useState<{ groupId: string; archived: boolean; threads: RoomThreadSummary[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const signature = stamps(group.tasks);
  const tasks = useRef(group.tasks);
  tasks.current = group.tasks;
  const loaded = answer?.groupId === group.id;
  const settled = useRef(loaded);
  settled.current = loaded;
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      api<RoomThreadSummariesResponse>(`/api/groups/${group.id}/threads/summary${archived ? "?archived=1" : ""}`)
        .then((response) => {
          if (!current) return;
          setAnswer({ groupId: group.id, archived, threads: response.threads });
          setFailed(false);
          // The feed draws a thread only when this room has a task with the same id. A Mac room's tasks stay in this
          // page: the summary was a read, and nothing here tells that machine which thread is open.
          if (!isPlaceId(group.id)) return;
          const had = tasks.current ?? [];
          const have = new Set(had.map((task) => task.threadId));
          const added = tasksFromSummaries(response.threads).filter((task) => !have.has(task.threadId));
          if (added.length) dispatch({ type: "groupPatched", group: { id: group.id, tasks: [...had, ...added] } });
        })
        .catch(() => { if (current) setFailed(true); });
    }, settled.current ? SETTLE_MS : 0);
    return () => { current = false; clearTimeout(timer); };
  }, [group.id, signature, attempt, archived, dispatch]);
  const threads = useMemo(() => (loaded ? feedThreads(group.tasks ?? [], answer.threads, archived && answer.archived) : null), [loaded, group.tasks, answer, archived]);
  return { threads, failed: failed && !loaded, retry: () => setAttempt((count) => count + 1) };
}
