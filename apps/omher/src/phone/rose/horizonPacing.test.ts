import { describe, expect, it } from "vitest";
import { HorizonPacing, horizonSize } from "./horizonPacing";

describe("portrait background", () => {
  it("respects physical pixels, tall phones and rotation", () => {
    expect(horizonSize(428, 926, 3, 1080)).toEqual([1080, 2337]);
    expect(horizonSize(926, 428, 3, 1080)).toEqual([2337, 1080]);
    expect(horizonSize(390, 844, 2, 1080)).toEqual([780, 1688]);
    expect(horizonSize(400, 1000, 3, 1080)).toEqual([960, 2400]);
  });

  it.each([60, 90, 120])("paces a %i Hz display at 60 fps with the original eight-second phase", hz => {
    const pacing = new HorizonPacing();
    const frames = Array.from({ length: 8 * hz }, (_, i) => pacing.tick(i * 1000 / hz))
      .filter(t => t !== null);
    expect(frames).toHaveLength(480);
    expect(frames[240]).toBeCloseTo(4);
    expect(pacing.edge).toBe(1080);
  });

  it("holds phase on pause and ignores an isolated late frame", () => {
    const pacing = new HorizonPacing();
    pacing.tick(0);
    const held = pacing.tick(85);
    pacing.pause();
    expect(pacing.tick(95000)).toBe(held);
    expect(pacing.edge).toBe(1080);
  });

  it("backs off under sustained pressure and cautiously recovers", () => {
    const pacing = new HorizonPacing();
    for (let i = 0; i <= 10; i++) pacing.tick(i * 50);
    expect(pacing.edge).toBe(900);
    for (let i = 1; i <= 730; i++) pacing.tick(500 + i * 1000 / 60);
    expect(pacing.edge).toBe(1080);
  });
});
