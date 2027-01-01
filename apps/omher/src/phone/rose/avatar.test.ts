import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import source from "./proto.js?raw";

function face() {
  const bot = { name: "default", host: null as string | null, avatar_rev: null as number | null };
  const style = { setProperty: vi.fn(), removeProperty: vi.fn() };
  const avatarOf = vi.fn();
  const render = runInNewContext(
    source.slice(source.indexOf("const eclipsePicture="), source.indexOf("function home()")) + "\navatarFor",
    {
      phone: { style },
      Art: { icon: (name: string) => name },
      L: {
        name: (id: string) => id,
        bots: () => [bot],
        kindOf: (id: string) => (id === "r2" ? "reviewer" : id === "s2" ? "slave" : "h"),
        store: { actions: { avatarOf } },
      },
    },
  ) as (id: string, online?: boolean) => string;
  return { render, style, bot, avatarOf };
}

it("uses Eclipse once for the local default with the existing status dot", () => {
  const { render, style, avatarOf } = face();
  expect(render("default")).toContain('class="green"');
  expect(render("default", false)).toContain('class="gray"');
  expect(style.setProperty).toHaveBeenCalledTimes(1);
  expect(style.setProperty).toHaveBeenCalledWith("--personal-picture", expect.stringContaining("data:image/svg+xml,"));
  expect(avatarOf).not.toHaveBeenCalled();
});

it("leaves remote profiles, fallback bots, reviewers and Dot alone", () => {
  const { render, style, bot } = face();
  bot.host = "remote";
  expect(render("default")).toContain("#bot1");
  expect(render("other")).toContain("#bot1");
  expect(render("s2")).toContain("#bot2");
  expect(render("dot")).toContain("avatar dot");
  expect(render("r2")).toContain("avatar review");
  expect(style.setProperty).not.toHaveBeenCalled();
});

it("prefers custom pictures by revision and ignores late replies after clearing", async () => {
  const { render, style, bot, avatarOf } = face();
  bot.avatar_rev = 1;
  const picture = "data:image/png;base64,AAAA";
  avatarOf.mockResolvedValueOnce({ rev: 1, data: picture });
  render("default");
  render("default");
  await vi.waitFor(() => expect(style.setProperty).toHaveBeenCalledWith("--personal-picture", 'url("' + picture + '")'));
  expect(avatarOf).toHaveBeenCalledTimes(1);
  bot.avatar_rev = 2;
  let release!: () => void;
  const reply = new Promise<void>(done => { release = done; });
  avatarOf.mockReturnValueOnce(reply.then(() => ({ rev: 2, data: picture })));
  render("default");
  bot.avatar_rev = null;
  render("default");
  release();
  await reply;
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(style.setProperty).toHaveBeenCalledTimes(2);
  expect(style.setProperty.mock.calls[1][1]).toContain("data:image/svg+xml,");
});

it("does not load remote URLs or mismatched custom revisions", async () => {
  const { render, bot, avatarOf, style } = face();
  bot.avatar_rev = 1;
  avatarOf.mockResolvedValueOnce({ rev: 1, data: "https://invalid.example/image" });
  render("default");
  await new Promise(resolve => setTimeout(resolve, 0));
  bot.avatar_rev = 2;
  avatarOf.mockResolvedValueOnce({ rev: 1, data: "data:image/png;base64,AAAA" });
  render("default");
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(style.setProperty).not.toHaveBeenCalled();
});
