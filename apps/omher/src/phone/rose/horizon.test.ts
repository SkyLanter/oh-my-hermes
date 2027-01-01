import { afterEach, expect, it, vi } from "vitest";
import { attachHorizon } from "./horizon";

// Exercise the actual native player policy without network or media access.
function fixture() {
  const dialog = { open: false };
  const video = Object.assign(new EventTarget(), {
    paused: true, src: "", style: {}, canPlayType: () => "probably",
    setAttribute: vi.fn(), hasAttribute() { return !!this.src; },
    play: vi.fn(async () => {}),
    pause: vi.fn(),
  });
  video.play.mockImplementation(async () => { video.paused = false; });
  video.pause.mockImplementation(() => { video.paused = true; });
  const classes = () => {
    const names = new Set<string>();
    return { add: (s: string) => names.add(s), contains: (s: string) => names.has(s) };
  };
  const insert = vi.fn();
  const host = Object.assign(new EventTarget(), {
    classList: classes(), isConnected: true,
    querySelector: (key: string) => key === "dialog" ? dialog : { after: insert },
  });
  host.classList.add("direct");
  const doc = Object.assign(new EventTarget(), {
    hidden: false, activeElement: { id: "" }, createElement: () => video,
    body: { classList: classes() }, documentElement: { classList: classes() },
  });
  const motion = Object.assign(new EventTarget(), { matches: false });
  const data = Object.assign(new EventTarget(), { matches: false });
  const connection = Object.assign(new EventTarget(), { saveData: false });
  let decode!: () => void;
  let mutation!: () => void;
  vi.stubGlobal("Image", class {
    naturalWidth = 1284;
    naturalHeight = 2778;
    set onload(callback: () => void) { decode = callback; }
  });
  vi.stubGlobal("MutationObserver", class {
    constructor(callback: () => void) { mutation = callback; }
    observe() {}
  });
  vi.stubGlobal("requestAnimationFrame", (fn: () => void) => fn());
  vi.stubGlobal("matchMedia", (q: string) => q.includes("motion") ? motion : data);
  vi.stubGlobal("navigator", { connection });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", new EventTarget());
  attachHorizon(host as unknown as HTMLElement, "poster.jpg", "loop.mp4");
  return { video, doc, host, dialog, motion, data, connection, insert, decode, changed: () => mutation() };
}

afterEach(() => { vi.unstubAllGlobals(); });

it("plays while idle, composing, and after the keyboard closes without restarting", async () => {
  const f = fixture();
  f.decode();
  expect(f.video.paused).toBe(false);
  f.doc.activeElement.id = "input";
  f.host.dispatchEvent(new Event("focusin"));
  f.doc.dispatchEvent(new Event("keydown"));
  f.host.dispatchEvent(new Event("input"));
  f.changed();
  expect(f.video.paused).toBe(false);
  f.doc.activeElement.id = "";
  f.host.dispatchEvent(new Event("focusout"));
  await Promise.resolve();
  expect(f.video.play).toHaveBeenCalledOnce();
  expect(f.video.pause).not.toHaveBeenCalled();
});

it("uses the initial composer tap while the poster is decoding only once", () => {
  const f = fixture();
  f.doc.activeElement.id = "input";
  f.doc.dispatchEvent(new Event("touchend"));
  expect(f.video.play).toHaveBeenCalledOnce();
  f.decode();
  expect(f.insert).toHaveBeenCalledOnce();
});

it("retries blocked autoplay synchronously on a composer tap", async () => {
  const f = fixture();
  f.video.play.mockRejectedValueOnce(new DOMException("Blocked", "NotAllowedError"));
  f.decode();
  await new Promise(resolve => setTimeout(resolve, 0));
  f.doc.activeElement.id = "input";
  f.doc.dispatchEvent(new Event("pointerup"));
  expect(f.video.play).toHaveBeenCalledTimes(2);
  expect(f.video.paused).toBe(false);
});

it.each(["motion", "data", "connection", "hidden", "menu", "paused"] as const)(
  "keeps %s policies in force even on early gestures", (guard) => {
    const f = fixture();
    if (guard === "hidden") f.doc.hidden = true;
    else if (guard === "menu") f.dialog.open = true;
    else if (guard === "paused") f.doc.body.classList.add("paused");
    else if (guard === "connection") f.connection.saveData = true;
    else f[guard].matches = true;
    f.doc.dispatchEvent(new Event("touchend"));
    f.decode();
    expect(f.video.src).toBe("");
    expect(f.video.play).not.toHaveBeenCalled();
  },
);
