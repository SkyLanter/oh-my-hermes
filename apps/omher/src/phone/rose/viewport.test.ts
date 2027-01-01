import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import source from "./proto.js?raw";

// Replay the shipped handlers with separate screen, layout and visual heights.
function fixture(app = true, layout = 926, width = 428, top = 47, installed = false) {
  const props: Record<string, string> = {};
  const style = { setProperty(name: string, value: string) { props[name] = value; } };
  const visual = Object.assign(new EventTarget(), { width, height: layout, offsetTop: 0, scale: 1 });
  const win = Object.assign(new EventTarget(), { visualViewport: visual });
  let fullWindow = false;
  const display = Object.assign(new EventTarget(), { matches: installed });
  const doc = Object.assign(new EventTarget(), {
    documentElement: {
      style, clientHeight: layout,
      toggleAttribute(key: string, on: boolean) { if (key === "data-full-window") fullWindow = on; },
    }, hidden: false, activeElement: null as null | { matches: () => boolean },
  });
  let keyboard = false;
  const phone = Object.assign(new EventTarget(), {
    style, toggleAttribute(_key: string, on: boolean) { keyboard = on; },
  });
  const env = {
    window: win, document: doc, phone, page: {}, innerHeight: layout,
    navigator: { standalone: app }, screen: { width: 428, height: 926 },
    getComputedStyle: () => ({ paddingTop: top + "px" }),
    matchMedia: () => display, following: false,
    requestAnimationFrame: (fn: () => void) => fn(), syncSettings() {}, setTimeout, clearTimeout,
  };
  const code = source.slice(source.indexOf("let layoutWidth="), source.indexOf("// Hash routes"));
  runInNewContext(code + "\nviewport()", env);
  function state() {
    return [props["--height"], props["--covered"], props["--offset"], keyboard];
  }
  function resize(height: number, offsetTop = 0) {
    Object.assign(visual, { height, offsetTop });
    visual.dispatchEvent(new Event("resize"));
    return state();
  }
  function focus() {
    doc.activeElement = { matches: () => true };
    phone.dispatchEvent(new Event("focusin"));
  }
  return { doc, win, state, resize, focus, display, fullWindow: () => fullWindow };
}

it("fills the installed app when the visible height omits the top inset", () => {
  const app = fixture();
  expect(app.resize(879)).toEqual(["926px", "0px", "0px", false]);
  expect(fixture(true, 879).state()).toEqual(["926px", "0px", "0px", false]);
  expect(fixture(true, 879, 390).state()[0]).toBe("879px");
  expect(fixture(true, 879, 428, 0).state()[0]).toBe("926px");
});

it("recovers a short installed layout even when safe-area values arrive late or differ", () => {
  for (const top of [0, 44, 47, 59]) {
    const app = fixture(false, 879, 427, top, true);
    expect(app.state()).toEqual(["926px", "0px", "0px", false]);
    expect(app.fullWindow()).toBe(true);
    app.focus();
    expect(app.resize(512, 78)).toEqual(["512px", "414px", "78px", true]);
    expect(app.fullWindow()).toBe(false);
    expect(app.resize(879)).toEqual(["926px", "0px", "0px", false]);
    expect(app.fullWindow()).toBe(true);
  }
  expect(fixture(true, 745).state()[0]).toBe("745px");
});

it("re-evaluates an installed window after the initial browser layout", () => {
  const app = fixture(false, 879);
  expect(app.state()[0]).toBe("879px");
  expect(app.fullWindow()).toBe(false);
  app.display.matches = true;
  app.display.dispatchEvent(new Event("change"));
  expect(app.state()[0]).toBe("926px");
  expect(app.fullWindow()).toBe(true);
});

it("keeps a focused field, clips the sky for keyboards, and restores on a short resume", () => {
  const app = fixture();
  app.focus();
  for (const height of [512, 455, 606, 872]) {
    expect(app.resize(height, 2)).toEqual([height + "px", (926 - height) + "px", "2px", true]);
  }
  const full = ["926px", "0px", "0px", false];
  expect(app.resize(879)).toEqual(full);
  const typing = app.resize(512, 92);
  app.win.dispatchEvent(new Event("pagehide"));
  expect(app.state()).toEqual(full);
  app.win.dispatchEvent(new Event("pageshow"));
  expect(app.state()).toEqual(typing);
  app.doc.hidden = true;
  app.doc.dispatchEvent(new Event("visibilitychange"));
  expect(app.state()).toEqual(full);
  app.resize(879);
  app.doc.hidden = false;
  app.doc.dispatchEvent(new Event("visibilitychange"));
  expect(app.state()).toEqual(full);
  expect(app.resize(926)).toEqual(full);
});

it("leaves Safari browser controls in charge of the usable area", () => {
  const tab = fixture(false);
  expect(tab.resize(879)).toEqual(["879px", "0px", "0px", false]);
  expect(tab.resize(745)).toEqual(["745px", "0px", "0px", false]);
  tab.focus();
  expect(tab.resize(438, 49)).toEqual(["438px", "307px", "49px", true]);
});
