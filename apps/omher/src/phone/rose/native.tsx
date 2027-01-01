import { createRoot } from "react-dom/client";
import { PhoneSettings } from "../PhoneSettings";
import { getStore } from "../../state/store";
import "./native.css";

/** Share omher's existing store and notification engine without starting another relay. */
export function mountPreferences(host: HTMLElement, update: (theme?: string, size?: string) => void) {
  const store = getStore();
  const root = createRoot(host);
  let ui = store.getState().ui;
  const off = store.subscribe(() => {
    const next = store.getState().ui;
    if (next.theme !== ui.theme || next.look.text !== ui.look.text) {
      update(next.theme !== ui.theme ? next.theme : undefined, next.look.text !== ui.look.text ? next.look.text : undefined);
    }
    ui = next;
  });
  root.render(<PhoneSettings />);
  return () => { off(); root.unmount(); };
}

