const { spawn } = require("child_process");
const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const port = 9333;
const p = spawn(edge, ["--headless=new","--disable-gpu","--remote-debugging-port="+port,"--user-data-dir=C:\\AI\\projects\\omher-rose-test\\edge-cdp","--window-size=390,844","about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  let targets;
  for (let i=0;i<40;i++){ try { targets = await (await fetch("http://127.0.0.1:"+port+"/json")).json(); break; } catch { await sleep(250);} }
  const t = targets.find(x => x.type === "page");
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  let id = 0; const pend = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id);} };
  const send = (method, params={}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
  const url = process.argv[2], out = process.argv[3];
  await send("Page.navigate", { url });
  await sleep(12000);
  const expr = process.argv[4] || "1";
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  console.log(JSON.stringify(r.result && r.result.result ? r.result.result.value : r).slice(0, 3000));
  const shot = await send("Page.captureScreenshot", { format: "png" });
  require("fs").writeFileSync(out, Buffer.from(shot.result.data, "base64"));
  ws.close(); p.kill(); process.exit(0);
})();