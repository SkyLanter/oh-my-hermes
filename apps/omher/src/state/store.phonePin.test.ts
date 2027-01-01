import { expect, it } from "vitest";
import { createStore, type BridgeLike } from "./store";
import { testConnection, emptyWorkspaceReply, testBot } from "./__fixtures__/bridge";
import type { BridgeStatus } from "../lib/bridge";
import { threadKey } from "../threads/types";

async function fixture() {
  let connection!: (s: BridgeStatus) => void;
  const calls: string[] = [];
  const row = {thread:"pin",title:"Shared",cwd:"",running:false,needs:false,started_at:1,message_count:0};
  const bridge: BridgeLike = {
    ...testConnection(undefined, h => { connection = h; }),
    request: (async (op: string, args: {thread?:string}) => {
      if(op==="hello") return {bridge:"mock",version:"test",hermes:{home:"/scratch"}};
      if(op==="bots.list") return {bots:[testBot({name:"default",is_default:true})]};
      if(op==="thread.list") return {threads:[row,{...row,thread:"other",running:true}]};
      if(op==="thread.open"){
        calls.push(args.thread!);
        return {...row, thread:args.thread, model:"m",provider:"p",reasoning:"low",messages:[], lost:[]};
      }
      return emptyWorkspaceReply(op);
    }) as BridgeLike["request"],
  };
  const store=createStore(bridge,{startAtHome:true});
  store.actions.phonePin(null);
  await store.actions.init();
  connection("open");
  await store.actions.loadThreads("default");
  store.actions.phonePin("pin");
  await store.actions.openThread("default","pin");
  return {store,calls,row,connection};
}

it("syncs only the pin and ignores busy-thread peeks, unchanged versions, and offline reads",async()=>{
  const {store,calls,row,connection}=await fixture();
  const a=store.actions;
  await a.openThread("default","other");
  expect(calls).toEqual(["pin"]);
  await Promise.all([a.refreshPhonePin(),a.refreshPhonePin()]);
  await a.refreshPhonePin();
  expect(calls).toEqual(["pin","pin"]);
  row.message_count++;
  row.running=true;
  await a.refreshPhonePin();
  expect(calls).toHaveLength(2);
  row.running=false;
  await a.refreshPhonePin();
  expect(calls).toHaveLength(3);
  connection("connecting");
  await a.refreshPhonePin(true);
  expect(calls).toHaveLength(3);
});
it("never overwrites an in-progress turn or queued input",async()=>{
  const {store,calls}=await fixture();
  const chat=store.getState().chats[threadKey("default","pin")];
  chat.pendingTurn="pending";
  await store.actions.refreshPhonePin(true);
  chat.pendingTurn=null;
  chat.turn={streaming:"still streaming"} as NonNullable<typeof chat.turn>;
  await store.actions.refreshPhonePin(true);
  expect(calls).toEqual(["pin"]);
  expect(chat.turn.streaming).toBe("still streaming");
});

