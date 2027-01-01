import { createRoot } from "react-dom/client";
import { PhoneSettings } from "../PhoneSettings";
import { getStore, useStore, selectAsks } from "../../state/store";
import Cards from "../../chat/cards/Cards.slot";
import { AskSheet } from "../AskSheet";
import { closeAsk } from "../nav";
import { PhoneNotice } from "../PhoneNotice";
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

function Pending({ bot, id, request }: { bot:string; id:string; request:string }) {
  const state = useStore();
  const ask = selectAsks(state).find(a =>
    a.bot === bot && a.item.id === id && a.item.request_id === request
  );
  if (!ask) return <p role="status">This request is no longer pending.</p>;
  return <>
    <Cards bot={ask.bot} item={ask.item} />
    <AskSheet />
    <PhoneNotice />
  </>;
}

export function mountRequest(host: HTMLElement, bot: string, id: string, request: string) {
  const root = createRoot(host);
  root.render(<Pending bot={bot} id={id} request={request} />);
  return () => { root.unmount(); closeAsk(); };
}

