// Keep one full-density short edge on phones and cap the long edge on folds.
export function horizonSize(width: number, height: number, dpr: number, edge: number) {
  const ratio = Math.min(dpr, edge / Math.min(width, height), 2400 / Math.max(width, height));
  return [Math.max(1, Math.round(width * ratio)), Math.max(1, Math.round(height * ratio))] as const;
}

// Prefer smooth motion. Give the GPU fewer pixels before asking for fewer frames.
const tiers = [[1080, 60], [900, 60], [720, 60], [720, 30], [540, 30], [440, 20]] as const;

export class HorizonPacing {
  private tier = 0;
  private previous: number | null = null;
  private deadline = 0;
  private missed = 0;
  private stable = 0;
  private seconds = 0;
  get edge() { return tiers[this.tier][0]; }

  pause() {
    this.previous = null;
    this.deadline = this.missed = this.stable = 0;
  }

  // Wall time, independent of refresh rate. First frame after a pause keeps
  // the same phase. Never try to catch up by rendering a burst of old frames.
  tick(now: number): number | null {
    const interval = 1000 / tiers[this.tier][1];
    if (this.previous !== null) {
      if (now + 1 < this.deadline) return null;
      const delta = now - this.previous;
      this.seconds = (this.seconds + Math.min(delta, 120) / 1000) % 8;
      if (delta > interval * 1.4) {
        this.missed += 2;
        this.stable = 0;
      } else {
        this.missed = Math.max(0, this.missed - 1);
        this.stable += delta;
      }
      if (this.missed >= 20 && this.tier < tiers.length - 1) {
        this.tier++;
        this.pause();
      } else if (this.stable >= 12000 && this.tier > 0) {
        this.tier--;
        this.pause();
      }
    }
    const step = 1000 / tiers[this.tier][1];
    this.deadline = this.previous === null || now - this.deadline > step * .5
      ? now + step : this.deadline + step;
    this.previous = now;
    return this.seconds;
  }
}
