const privateRequest: RequestInit = {
  credentials: "same-origin", mode: "same-origin", cache: "no-store",
  redirect: "error", referrerPolicy: "no-referrer",
};

// Only accept IDs in the authenticated thread.list result, never a route or a title.
export async function sharedIndex(ids: string[], request = fetch): Promise<number | null> {
  if (!ids.length || ids.length > 128) return null;
  const response = await request("/rose/shared-thread", {
    ...privateRequest, method: "POST",
    // WebKit can send Origin: null with no-referrer on a POST. Keep the
    // origin for the host check without disclosing the page path or query.
    referrerPolicy: "strict-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(ids),
  });
  if (response.status === 404) {
    // The old Rust phone host can serve new assets while sockets stay attached.
    // The one local pin marker is provisioned from main-thread.txt outside the
    // build. It contains only true. No discovery or listing of other chats.
    if (ids.length !== 1 || !/^local-[0-9a-f]{64}$/.test(ids[0])) return null;
    const marker = await request("/assets/phone-pin/" + ids[0] + ".json", privateRequest);
    if (!marker.ok || !marker.headers.get("content-type")?.startsWith("application/json")) return null;
    return (await marker.json()) === true ? 0 : null;
  }
  if (!response.ok) return null;
  const index = await response.json();
  return Number.isInteger(index) && index >= 0 && index < ids.length &&
    ids.indexOf(ids[index]) === ids.lastIndexOf(ids[index]) ? index : null;
}
