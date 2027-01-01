import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import source from "./proto.js?raw";

// Run the shipped classic-script handlers with a fake browser only. No audio,
// browser permissions, storage, or network adapter is available in this VM.
function fixture() {
  vi.useFakeTimers();
  const listeners: Record<string, () => void> = {};
  const addEventListener = (name: string, fn: () => void) => { listeners[name] = fn; };
  const start = vi.fn(), stop = vi.fn(), abort = vi.fn(), send = vi.fn();
  let speech: any;
  class Local {
    private local = false;
    get processLocally() { return this.local; }
    set processLocally(value) { this.local = value; }
    constructor() { speech = this; }
    start = start;
    stop = stop;
    abort = abort;
  }
  const state = { drafts: { pin: "one three" } };
  const input = {
    value: state.drafts.pin, selectionEnd: 3, maxLength: 4000, focus: vi.fn(),
    setRangeText(words: string, from: number, to: number) {
      input.value = input.value.slice(0, from) + words + input.value.slice(to);
    },
    dispatchEvent: vi.fn(() => { state.drafts.pin = input.value; }),
  };
  const dlg = { open: false, addEventListener };
  const doc = { hidden: false, hasFocus: () => true, addEventListener };
  const win: Record<string, unknown> = { isSecureContext: true, SpeechRecognition: Local, addEventListener };
  const ctx = {
    document: doc, window: win, dlg, navigator: { language: "en-US" }, Event,
    location: { hash: "#/chat/default/pin" }, state, chatKey: "pin",
    sheet: "", id: "default", thread: "pin", base: "chat", playing: false,
    L: { writable: () => true, store: { actions: { send, threadSend: send } } },
    sharedRoute: () => true, setTimeout, clearTimeout, toast: vi.fn(), send,
    $: (key: string) => key === "#input" ? input : {},
    btn: (name: string) => name, sheetFrame: vi.fn(),
    show: (key: string) => { ctx.sheet = key; dlg.open = true; },
    dismiss: () => { ctx.sheet = ""; dlg.open = false; listeners.close(); },
  };
  const code = source.slice(source.indexOf("let voiceRun="), source.indexOf("function showSheet()"));
  const action = source.slice(source.indexOf("function act(action,el)"), source.indexOf("document.addEventListener('click'"));
  const act = runInNewContext(code + "\n" + action + "\nact", ctx);
  const begin = () => { act("sheet:voice"); act("startVoice"); };
  const result = (text: string, final = true) => speech.onresult({
    results: [Object.assign([{ transcript: text }], { isFinal: final })],
  });
  return { ctx, doc, win, input, state, act, begin, listeners, start, stop, abort,
    send, result, get speech() { return speech; } };
}

afterEach(() => vi.useRealTimers());

it("requires explicit start and appends final speech once at the saved caret without sending", () => {
  const f = fixture();
  f.act("startVoice");
  f.act("sheet:voice");
  expect(f.start).not.toHaveBeenCalled();
  f.act("startVoice");
  f.act("startVoice");
  expect(f.start).toHaveBeenCalledOnce();
  expect(f.speech.processLocally).toBe(true);
  expect(f.ctx.sheetFrame.mock.lastCall?.[2]).toBe("stopVoicedismiss");
  f.result("interim", false);
  f.act("stopVoice");
  expect(f.stop).toHaveBeenCalledOnce();
  expect(f.state.drafts.pin).toBe("one three");
  f.result("two");
  f.speech.onend();
  f.speech.onend();
  expect(f.state.drafts.pin).toBe("one two three");
  expect(f.input.dispatchEvent).toHaveBeenCalledOnce();
  expect(f.send).not.toHaveBeenCalled();
});

it.each(["http", "missing", "remote only"])("focuses the keyboard without recording on %s", (reason) => {
  const f = fixture();
  if (reason === "http") f.win.isSecureContext = false;
  else f.win.SpeechRecognition = reason === "missing" ? undefined : class { start = f.start; };
  f.act("sheet:voice");
  expect(f.input.focus).toHaveBeenCalledOnce();
  expect(f.ctx.toast).toHaveBeenCalledWith(expect.stringContaining("keyboard"));
  expect(f.start).not.toHaveBeenCalled();
});

it.each(["blur", "pagehide", "visibilitychange", "close", "route"])("cancels on %s and drops late transcripts", (event) => {
  const f = fixture();
  f.begin();
  f.result("discard");
  if (event === "route") {
    f.ctx.location.hash = "#/home";
    f.result("late");
  } else if (event === "close") f.act("dismiss");
  else {
    f.doc.hidden = event === "visibilitychange";
    f.listeners[event]();
  }
  f.result("late");
  f.speech.onend();
  expect(f.abort).toHaveBeenCalledOnce();
  expect(f.state.drafts.pin).toBe("one three");
  expect(f.send).not.toHaveBeenCalled();
});

it("handles a permission denial and a recognition service that never ends", () => {
  const f = fixture();
  f.begin();
  f.speech.onerror({ error: "not-allowed" });
  expect(f.input.focus).toHaveBeenCalledOnce();
  f.begin();
  vi.advanceTimersByTime(65000);
  expect(f.stop).toHaveBeenCalledOnce();
  expect(f.abort).toHaveBeenCalledTimes(2);
  expect(f.send).not.toHaveBeenCalled();
});

it("aborts a late permission grant even if another draft has already opened", () => {
  const f = fixture();
  f.begin();
  const pending = f.speech;
  f.listeners.blur();
  f.begin();
  pending.onstart();
  pending.onend();
  expect(f.abort).toHaveBeenCalledTimes(2);
  f.result("two");
  f.speech.onend();
  expect(f.state.drafts.pin).toBe("one two three");
  expect(f.send).not.toHaveBeenCalled();
});

it.each(["changed", "capacity"])("keeps the original draft intact on %s", (reason) => {
  const f = fixture();
  f.begin();
  if (reason === "changed") f.input.value = f.state.drafts.pin = "new";
  else f.input.maxLength = f.input.value.length;
  f.result("two");
  f.speech.onend();
  expect(f.input.dispatchEvent).not.toHaveBeenCalled();
  expect(f.state.drafts.pin).toBe(reason === "changed" ? "new" : "one three");
});
