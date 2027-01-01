import { expect, it, vi } from "vitest";
import { sharedIndex } from "./sharedIndex";

const pin = "local-" + "b".repeat(64);
const missing = () => new Response(null, { status: 404 });
it("keeps the origin on the WebKit POST without sending a page path", async () => {
  const request = vi.fn().mockResolvedValueOnce(Response.json(0));
  expect(await sharedIndex([pin], request)).toBe(0);
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith("/rose/shared-thread", {
    method: "POST", credentials: "same-origin", mode: "same-origin",
    redirect: "error", cache: "no-store", referrerPolicy: "strict-origin",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify([pin]),
  });
});
it("resolves the authenticated local ID on the legacy Rust host", async () => {
  const request = vi.fn().mockResolvedValueOnce(missing()).mockResolvedValueOnce(Response.json(true));
  expect(await sharedIndex([pin], request)).toBe(0);
  expect(request).toHaveBeenLastCalledWith("/assets/phone-pin/" + pin + ".json",
    expect.objectContaining({ mode: "same-origin", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer" }));
});
it("will not follow an alternate route, duplicate ID or a guessed title", async () => {
  for (const ids of [[], [pin, pin], [pin, "other"], ["../"], ["Retarded Hermes"]]) {
    const request = vi.fn().mockImplementation(missing);
    expect(await sharedIndex(ids, request)).toBeNull();
    expect(request.mock.calls.length).toBeLessThanOrEqual(1);
  }
});
it("requires an explicitly provisioned marker on an older host", async () => {
  for (const answer of [missing(), Response.json(false), new Response("true"), Response.json(1)]) {
    expect(await sharedIndex([pin], vi.fn().mockResolvedValueOnce(missing()).mockResolvedValueOnce(answer))).toBeNull();
  }
});
it("honors a modern host refusal or error without falling back", async () => {
  for (const answer of [Response.json(null), Response.json(-1), Response.json(1), Response.json("0"),
      new Response(null, { status: 403 }), new Response(null, { status: 500 })]) {
    const request = vi.fn().mockResolvedValueOnce(answer);
    expect(await sharedIndex([pin], request)).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
  }
  expect(await sharedIndex(["other", pin], vi.fn().mockResolvedValueOnce(Response.json(1)))).toBe(1);
  expect(await sharedIndex([pin, pin], vi.fn().mockResolvedValueOnce(Response.json(0)))).toBeNull();
});
