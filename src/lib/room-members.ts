import type { Bot } from "@/state/store";

export function nextMemberIds(current: string[], picked: Set<string>, order: string[]): string[] {
  return [...current.filter((id) => picked.has(id)), ...order.filter((id) => picked.has(id) && !current.includes(id))];
}

/** Bots of a room, in its member order. A Mac bot is not in this computer's own list, so the other place is looked at first. */
export function membersOfRoom(memberIds: readonly string[], local: readonly Bot[], placed: readonly Bot[]): Bot[] {
  const byId = new Map<string, Bot>();
  for (const bot of placed) byId.set(bot.id, bot);
  for (const bot of local) if (!byId.has(bot.id)) byId.set(bot.id, bot);
  return memberIds.flatMap((id) => {
    const bot = byId.get(id);
    return bot ? [bot] : [];
  });
}
