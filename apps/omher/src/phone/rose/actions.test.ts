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

it("ignores old thread switch and create actions", () => {
  const go = vi.fn();
  tap("thread:sess:record-9", { go, id: "default" });
  tap("thread:main", { go, id: "default" });
  tap("create", {go,id:"default"});
  expect(go).not.toHaveBeenCalled();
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
  Object.assign(view.L,{pinnedId:''});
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
  const render = vi.fn();
  const setTimeout = vi.fn((_callback: () => void, _ms: number) => 42);
  const clearTimeout = vi.fn();
  const app = runInNewContext(sourceBlock + "\n({launchShared,cancelLaunch})", {
    location: {hash}, go, L, render, setTimeout, clearTimeout,
  });
  return { ...app, go, sharedThread, status, render, setTimeout, clearTimeout };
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
  expect(app.setTimeout).toHaveBeenCalledTimes(1);
  expect(app.clearTimeout).toHaveBeenCalledWith(42);
  expect(app.render).not.toHaveBeenCalled();
});

it("releases the launch header if the relay stalls and ignores a late pin", async () => {
  const app = coldLaunch();
  app.launchShared();
  Object.assign(app.status, { conn: "open", botsRead: true });
  app.launchShared();
  app.setTimeout.mock.calls[0][0]();
  await Promise.resolve();
  app.launchShared();
  expect(app.render).toHaveBeenCalledTimes(1);
  expect(app.sharedThread).toHaveBeenCalledTimes(1);
  expect(app.go).not.toHaveBeenCalled();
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
    expect(app.render).toHaveBeenCalledTimes(reason === "interaction" ? 0 : 1);
  }
});

it("hides account fields and expired percentages from the usage drawer", () => {
  const snippet = source.slice(source.indexOf("function usageBody"), source.indexOf("function draftShortcut"));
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

it("accepts only the confirmed personal thread", () => {
  const code = source.slice(source.indexOf("function sharedRoute("), source.indexOf("function render()"));
  const L = {pinnedId:"local-pin"};
  const allowed = runInNewContext(code+"\nsharedRoute", {L});
  expect(allowed("default", "local-pin")).toBe(true);
  expect(allowed("default", "main")).toBe(false);
  expect(allowed("default", "local-other")).toBe(false);
  expect(allowed("worker", "local-pin")).toBe(false);
  L.pinnedId="";
  expect(allowed("default", "local-pin")).toBe(false);
  expect(source).not.toMatch(/\.newThread\(|sheet:threads|goto:chat\/h\//);
});

function modelFixture(){
  const options={current:{provider:"default-provider",model:"default-model"},reasoning_levels:["medium"],providers:[
    {name:"Native",slug:"native",models:["example"]},
  ]};
  const chat={model:"example",provider:"native",reasoning:"low",reasoningLevels:["low","high"]};
  const actions={setModel:vi.fn(),threadSetModel:vi.fn()};
  const store={actions,getState:()=>({models:{default:options},chats:{pin:chat}})};
  const text=source.slice(source.indexOf("function modelRoute"),source.indexOf("async function modelSheet"));
  const helpers=runInNewContext(text+"\n({modelRoute,saveModelChoice})");
  return {store,actions,helpers};
}

it("uses the thread route, never another chat's levels or an invented list",()=>{
  const {store,helpers}=modelFixture();
  const model=helpers.modelRoute(store,"default","pin","pin");
  expect(model.levels).toEqual(["low","high"]);
  expect(model.model).toBe("example");
  expect(model.choices).toEqual([{name:"Native",provider:"native",model:"example"}]);
  const missing=helpers.modelRoute(store,"default","missing","missing");
  expect(missing.model).toBe("");
  expect(missing.levels).toEqual([]);
});

it("uses only the requested thread and reports an unconfirmed native change",async()=>{
  const {store,actions,helpers}=modelFixture();
  const status=await helpers.saveModelChoice(store,"default","pin","pin",{reasoning:"high"});
  expect(actions.threadSetModel).toHaveBeenCalledWith("default","pin",{reasoning:"high"});
  expect(actions.setModel).not.toHaveBeenCalled();
  expect(status).toContain("did not confirm");
});

it("prepares shortcuts locally, keeps draft text and never overwrites it with a command",()=>{
  const script=source.slice(source.indexOf("function draftShortcut("),source.indexOf("async function shortcuts("));
  const state={drafts:{chat:"keep this text"}};
  const insert=runInNewContext(script+"\ndraftShortcut", {id:"default",thread:"pin",sharedRoute:()=>true,
   state,chatKey:"chat",base:"chat",file:null,save:vi.fn(),dismiss:vi.fn(),$:()=>({focus:vi.fn(),setSelectionRange:vi.fn()})});
  expect(insert("/usage",true)).toContain("Finish");
  expect(state.drafts.chat).toBe("keep this text");
  insert("$plan",false);
  expect(state.drafts.chat).toBe("$plan keep this text");
});
