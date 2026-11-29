import { beforeEach, describe, expect, it, vi } from "vitest";

const openPlaceBot = vi.fn();
vi.mock("@/lib/place-chat", () => ({ openPlaceBot: (...args: unknown[]) => openPlaceBot(...args) }));

import { openThread } from "./thread-navigation";

const local = { id: "scout", name: "Local", threadId: "t1", tasks: [] as [] };

beforeEach(() => { openPlaceBot.mockClear(); });

describe("opening a Mac thread keeps the cloud: id", () => {
  it("opens the Mac bot here when the same raw id exists on this computer", () => {
    const dispatch = vi.fn();
    const opened = openThread(dispatch, { botId: "cloud:scout", threadId: "cloud:t1" }, { bots: [local], groups: [] }, false);
    expect(opened).toBe(true);
    expect(openPlaceBot).toHaveBeenCalledWith("scout", dispatch);
    expect(dispatch).toHaveBeenCalledWith({ type: "select", id: "cloud:scout" });
    expect(dispatch).not.toHaveBeenCalledWith({ type: "select", id: "scout" });
    expect(dispatch.mock.calls.some(([action]) => action?.type === "notice")).toBe(false);
  });

  it("still opens this computer's own bot for its own thread", () => {
    const dispatch = vi.fn();
    const opened = openThread(dispatch, { botId: "scout", threadId: "t1" }, { bots: [local], groups: [] }, false);
    expect(opened).toBe(true);
    expect(openPlaceBot).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledWith({ type: "select", id: "scout" });
  });
});
