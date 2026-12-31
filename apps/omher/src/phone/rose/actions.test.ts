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
