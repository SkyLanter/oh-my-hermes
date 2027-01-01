import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import source from "./proto.js?raw";

// Replay the shipped handlers with separate screen, layout and visual heights.
function fixture(app = true, layout = 926, width = 428, top = 47) {
  const props: Record<string, string> = {};
  const style = { setProperty(name: string, value: string) { props[name] = value; } };
  const visual = Object.assign(new EventTarget(), { width, height: layout, offsetTop: 0, scale: 1 });
  const win = Object.assign(new EventTarget(), { visualViewport: visual });
  const doc = Object.assign(new EventTarget(), {
    documentElement: { style, clientHeight: layout }, hidden: false, activeElement: null as null | { matches: () => boolean },
  });
  let keyboard = false;
  const phone = Object.assign(new EventTarget(), {
    style, toggleAttribute(_key: string, on: boolean) { keyboard = on; },
  });
  const env = {
    window: win, document: doc, phone, page: {}, innerHeight: layout,
    navigator: { standalone: app }, screen: { width: 428, height: 926 },
    getComputedStyle: () => ({ paddingTop: top + "px" }),
    matchMedia: () => ({ matches: false }), following: false,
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
  return { doc, win, state, resize, focus };
}

it("fills the installed app when the visible height omits the top inset", () => {
  const app = fixture();
  expect(app.resize(879)).toEqual(["926px", "0px", "0px", false]);
  expect(fixture(true, 879).state()).toEqual(["926px", "0px", "0px", false]);
  expect(fixture(true, 879, 390).state()[0]).toBe("879px");
  expect(fixture(true, 879, 428, 0).state()[0]).toBe("879px");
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
