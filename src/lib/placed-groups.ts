// Mac rooms, as this computer's sidebar lists them: the same rows as this computer's own rooms, with cloud: in front of
// every id. The list carries names, departments, member ids and thread titles. A transcript is read when the room is
// opened, through the place proxy. Membership is not written back.
import { useEffect, useRef } from "react";
import { placeId } from "../../shared/place-ids";
import type { Group } from "@/state/store";
import { useStoreDispatch } from "@/state/store-select";
import { useStoreRef } from "@/state/store-ref";
import { isPlaceId } from "./place-chat";
import { usePlacesTogetherPart, type PlacesTogetherState } from "./places-together";

export interface PlaceGroupTask {
  threadId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  lastThreadOrderAt: number;
}

export interface PlaceFarMember {
  id: string;
  name: string;
  place?: string;
  state: "ok" | "off" | "missing";
}

export interface PlaceGroupRow {
  id: string;
  threadId: string;
  name: string;
  section?: string;
  dm?: boolean;
  unread?: boolean;
  memberIds?: string[];
  farMembers?: PlaceFarMember[];
  tasks?: PlaceGroupTask[];
}

/** A room row as this page's store holds it. No transcript: opening the room reads that. */
export function placedGroup(row: PlaceGroupRow): Group {
  return {
    id: placeId(row.id),
    threadId: placeId(row.threadId),
    name: row.name,
    memberIds: (row.memberIds ?? []).map((id) => placeId(id)),
    ...(row.farMembers?.length ? { farMembers: row.farMembers.map((member) => ({ ...member, id: placeId(member.id), place: member.place ?? "" })) } : {}),
    defaultResponder: { kind: "mentions" },
    bulletin: "",
    unread: row.unread === true,
    createdAt: 0,
    messages: [],
    ...(row.tasks?.length ? { tasks: row.tasks.map((task) => ({ ...task, threadId: placeId(task.threadId) })) } : {}),
    ...(row.section ? { section: row.section } : {}),
    ...(row.dm ? { dm: true } : {}),
  };
}

let lastRows: { state: PlacesTogetherState | null; text: string; rows: PlaceGroupRow[] | null } = { state: null, text: "", rows: null };

/** The other place's rooms once that place has answered. Null while it is loading, asleep or out of reach, so a gap in
 * the answer never takes the rows off the list. */
export function placedGroupRows(state: PlacesTogetherState | null): PlaceGroupRow[] | null {
  if (state === lastRows.state) return lastRows.rows;
  const other = state?.other as { state?: string; groups?: PlaceGroupRow[] } | null | undefined;
  const rows = other?.state === "ready" ? (other.groups ?? []) : null;
  const text = JSON.stringify(rows);
  lastRows = { state, text, rows: text === lastRows.text ? lastRows.rows : rows };
  return lastRows.rows;
}

/** Keeps Mac rooms in this page's store, beside this computer's own. Membership is not written either way. */
export function PlacedGroupKeeper() {
  const rows = usePlacesTogetherPart(placedGroupRows);
  const dispatch = useStoreDispatch();
  const store = useStoreRef();
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (!rows) return;
    const text = JSON.stringify(rows);
    if (text === seen.current) return;
    seen.current = text;
    const wanted = new Set(rows.map((row) => placeId(row.id)));
    for (const group of store.state().groups) {
      if (isPlaceId(group.id) && !wanted.has(group.id)) dispatch({ type: "groupDeleted", groupId: group.id });
    }
    for (const row of rows) {
      const { messages: _messages, unread, ...patch } = placedGroup(row);
      // Opening a room clears its mark here only. The next read must not put that mark back while the room is open,
      // and this page does not tell the other machine the room was read.
      dispatch({ type: "groupPatched", group: store.state().selectedId === patch.id ? patch : { ...patch, unread } });
    }
  }, [rows, dispatch, store]);
  return null;
}
