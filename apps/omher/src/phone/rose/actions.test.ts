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
