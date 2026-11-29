/** Threads of a Mac room, taken from the summary this window already read, and kept only in this page's store. */

export interface ThreadSummaryLine {
  threadId: string;
  first: { text: string; at: number } | null;
  lastReplyAt: number | null;
}

export interface PlaceRoomTask {
  threadId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  lastThreadOrderAt: number;
}

/** One local task per summary that has a first line. The title is that line, shortened. */
export function tasksFromSummaries(summaries: readonly ThreadSummaryLine[]): PlaceRoomTask[] {
  return summaries.flatMap((summary) => {
    const first = summary.first;
    if (!first || typeof first.at !== "number" || !summary.threadId) return [];
    const title = first.text.replace(/\s+/g, " ").trim().slice(0, 80);
    const at = summary.lastReplyAt ?? first.at;
    return [{ threadId: summary.threadId, title: title || "·", createdAt: first.at, updatedAt: at, lastThreadOrderAt: at }];
  });
}
