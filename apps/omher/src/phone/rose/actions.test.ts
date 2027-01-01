import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import source from "./proto.js?raw";

// Exercise the actual classic-script handler. Keep this UI unit test
// independent of the relay, user storage and browser navigation.
function tap(action: string, view: Record<string, unknown>) {
  const handler = source.slice(source.indexOf("function act(action,el)"), source.indexOf("document.addEventListener('click'"));
  runInNewContext(handler + "\nact(action, null)", { action, sheet: "", ...view });
}

it("retains the complete machine and stream target on a fleet tap", () => {
  const go = vi.fn();
  tap("goto:watch/fleet:nuc3:run-7/job41", { go });
  expect(go).toHaveBeenCalledWith("watch/fleet:nuc3:run-7/job41", false);
});

it("keeps a saved session distinct from an ordinary thread", () => {
  const go = vi.fn();
  tap("thread:sess:record-9", { go, id: "h" });
  tap("thread:main", { go, id: "h" });
  expect(go.mock.calls).toEqual([["watch/fleet:nuc1:record-9", true], ["chat/h/main", true]]);
});

it("expands the selected lead only and collapses it without losing its row", () => {
  const state = { expanded: {} };
  const scrollIntoView = vi.fn();
  const find = vi.fn(() => ({ scrollIntoView }));
  const view = { state, save: vi.fn(), render: vi.fn(), $: find, CSS: { escape: String } };
  const list = source.slice(source.indexOf("function children("), source.indexOf("function twist("));
  const rows = (machine: string): string => runInNewContext(list +
    "\nchildren({id:'order-7'},{id:machine},{total:5})", {
    machine, state, agentRow: () => "*", btn: (value: string) => value, ic: () => "",
  });
  const button = rows("nuc3").slice(3);
  tap(button, view);
  expect(rows("nuc3")).toMatch(/^\*{5}all:/);
  expect(rows("nuc2")).toMatch(/^\*{3}all:/);
  tap(button, view);
  expect(rows("nuc3")).toMatch(/^\*{3}all:/);
  expect(find).toHaveBeenCalledWith('[data-kids="order-7-nuc3"]');
  expect(scrollIntoView).toHaveBeenCalledOnce();
});

it("jumps to the first actual failed step in the open log and tolerates a closed log", () => {
  const step = { open: false, scrollIntoView: vi.fn() };
  const dlg = { querySelector: vi.fn().mockReturnValueOnce(step).mockReturnValueOnce(null) };
  tap("failure", { dlg });
  expect(dlg.querySelector).toHaveBeenCalledWith('details[data-fail="true"]');
  expect(step.open).toBe(true);
  expect(step.scrollIntoView).toHaveBeenCalledOnce();
  expect(() => tap("failure", { dlg })).not.toThrow();
});

it("opens only the matched shared thread and ignores late navigation", async () => {
  const location = { hash: "#home" };
  const go = vi.fn();
  const toast = vi.fn();
  const sharedThread = vi.fn().mockResolvedValueOnce({thread: "local-a"})
    .mockResolvedValueOnce(null).mockResolvedValueOnce({thread: "local-b"});
  const view = { location, go, toast, L: {sharedThread} };
  tap("openShared", view);
  await Promise.resolve();
  expect(go).toHaveBeenCalledWith("chat/default/local-a", false);
  tap("openShared", view);
  await Promise.resolve();
  expect(toast).toHaveBeenCalledOnce();
  tap("openShared", view);
  location.hash = "#watch";
  await Promise.resolve();
  expect(go).toHaveBeenCalledOnce();
});

function coldLaunch(hash = "") {
  const go = vi.fn();
  const sharedThread = vi.fn().mockResolvedValue({ thread: "local-pin" });
  const status = { conn: "connecting", botsRead: false };
  const sourceBlock = source.slice(source.indexOf("let launch=location.hash"), source.indexOf("function render()"));
  const L = { store: { getState: () => status }, hermes: () => ({ name: "default" }), sharedThread };
  const app = runInNewContext(sourceBlock + "\n({launchShared,cancelLaunch})", {
    location: {hash}, window: {addEventListener: vi.fn()}, go, L,
  });
  return { ...app, go, sharedThread, status };
}

it("waits for the native bot list and opens the pin once without adding a back entry", async () => {
  const app = coldLaunch();
  app.launchShared();
  expect(app.sharedThread).not.toHaveBeenCalled();
  Object.assign(app.status, { conn: "open", botsRead: true });
  app.launchShared();
  app.launchShared();
  await Promise.resolve();
  expect(app.sharedThread).toHaveBeenCalledTimes(1);
  expect(app.go.mock.calls).toEqual([["chat/default/local-pin", true]]);
});

it("never supersedes a deep link, including an explicit home link", () => {
  for (const hash of ["#/home", "#/fleet", "#/chat/default/local-other", "#/needs"]) {
    const app = coldLaunch(hash);
    Object.assign(app.status, { conn: "open", botsRead: true });
    app.launchShared();
    expect(app.sharedThread).not.toHaveBeenCalled();
  }
});

it("stays in Chats on a missing pin, a lookup error or interaction during startup", async () => {
  for (const reason of ["missing", "error", "interaction"]) {
    const app = coldLaunch();
    Object.assign(app.status, { conn: "open", botsRead: true });
    if (reason === "missing") app.sharedThread.mockResolvedValueOnce(null);
    if (reason === "error") app.sharedThread.mockRejectedValueOnce(new Error("offline"));
    app.launchShared();
    if (reason === "interaction") app.cancelLaunch();
    await Promise.resolve();
    await Promise.resolve();
    expect(app.go).not.toHaveBeenCalled();
  }
});

it("hides account fields and expired percentages from the usage drawer", () => {
  const snippet = source.slice(source.indexOf("function usageBody"), source.indexOf("function usageSheet"));
  const data = {
    providers: [{ id: "codex", account: "private", windows: [
      { label: "Weekly", used_percent: 72, resets_at: 10 }, { label: "5 hours", used_percent: 30 },
    ] }],
    api_providers: [{ provider: "other", day: { calls: 7 } }],
  };
  const html = runInNewContext(snippet + "\nusageBody(data)", { data, title: String, row: String, E: String });
  expect(html).toContain("Awaiting update");
  expect(html).toContain("30% used");
  expect(html).toContain("7 calls");
  expect(html).not.toMatch(/private|72%/);
});

it("uses the short shared name only for the matched ID and leaves the thread keys intact", () => {
  const code = source.slice(source.indexOf("const threadList="), source.indexOf("function lastOf"));
  const threads = { default: [
    {thread:"local-pin",title:"Retarded Hermes Main"},
    {thread:"local-other",title:"Other Main"},
  ]};
  const L = { pinnedId:"local-pin", store:{getState:()=>({threads})}, plain:String, clock:()=>"" };
  const rows = runInNewContext(code+"\nthreadList()", {id:"default",L,lastOf:()=>""});
  expect(rows[1]).toMatchObject({id:"local-pin",name:"Retarded Hermes"});
  expect(rows[2]).toMatchObject({id:"local-other",name:"Other Main"});
});
