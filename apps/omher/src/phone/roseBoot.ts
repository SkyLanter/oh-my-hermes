import nightSky from "./rose/assets/night-sky.jpg?url";
import nightLoop from "./rose/assets/night-loop.mp4?url";
import { attachHorizon } from "./rose/horizon";
// Rose Tide phone redesign (Astra v1). The phone page draws Astra's prototype shell 1:1 and fills it with live omher
// data from the same store the old phone page used. No sample data: every name, message, job and count comes from the
// bridge or the fleet readers.
import "./rose/proto.css";
import wingUrl from "./rose/assets/wing.svg?url";
import artUrl from "./rose/art.js?url";
import protoUrl from "./rose/proto.js?url";
import { getStore } from "../state/store";
import { noteServerMode } from "../app/remote";
import { invoke } from "@tauri-apps/api/core";
import { openSaved, keepDrafts } from "./saved";
import { startLive } from "./rose/live";

declare global {
  interface Window {
    __ROSE_WING__?: string;
  }
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("load " + src));
    document.head.appendChild(s);
  });
}

document.documentElement.dataset.narrow = "true";
document.body.innerHTML =
  '<div id="phone" class="direct reference-sky"><div id="sky" aria-hidden="true"></div><main id="page"></main><nav aria-label="Main tabs" hidden></nav>' +
  '<div id="notice" role="status" hidden></div><dialog aria-labelledby="sheetTitle"></dialog><input id="upload" type="file" hidden></div>';
window.__ROSE_WING__ = wingUrl;

openSaved();
invoke<{ mode?: string; host?: string; label?: string }>("bridge_status").then(noteServerMode, () => noteServerMode(null));
keepDrafts(() => {
  const s = getStore().getState();
  return { selected: s.selectedBot, names: s.bots.map((b) => b.name) };
});

void getStore().actions.init();
startLive();
await loadScript(artUrl);
await loadScript(protoUrl);
attachHorizon(document.getElementById("phone")!, nightSky, nightLoop);
