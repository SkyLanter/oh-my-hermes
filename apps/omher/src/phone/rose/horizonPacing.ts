// Keep one full-density short edge on phones and cap the long edge on folds.
export function horizonSize(width: number, height: number, dpr: number, edge: number) {
  const ratio = Math.min(dpr, edge / Math.min(width, height), (edge > 1080 ? 2778 : 2400) / Math.max(width, height));
  return [Math.max(1, Math.round(width * ratio)), Math.max(1, Math.round(height * ratio))] as const;
}

// Start at 1080, then try native density after four healthy seconds.
// Reduce cloud detail before losing sharpness on the ring.
const tiers = [[1284, 60], [1080, 60], [1080, 60], [900, 60],
               [720, 60], [720, 30], [540, 30], [440, 20]] as const;

export class HorizonPacing {
  private tier = 1;
  private retry = 4000;
  private previous: number | null = null;
  private deadline = 0;
  private missed = 0;
  private stable = 0;
  private seconds = 0;
  get edge() { return tiers[this.tier][0]; }

  get simple() { return this.tier >= 2; }

  // Fade only the atmospheric effects in once, never on a loop or resume.
  get activity() {
    const t = Math.min(1, this.seconds / .35);
    return t * t * (3 - 2 * t);
  }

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
      this.seconds += Math.min(delta, 120) / 1000;
      if (delta > interval * 1.4) {
        this.missed += 2;
        this.stable = 0;
      } else {
        this.missed = Math.max(0, this.missed - 1);
        this.stable += delta;
      }
      if (this.missed >= 20 && this.tier < tiers.length - 1) {
        // A failed promotion gets a longer cooldown, including native probes.
        this.retry = Math.min(60000, Math.max(12000, this.retry * 2));
        this.tier++;
        this.pause();
      } else if (this.stable >= this.retry && this.tier > 0) {
        this.tier--;
        this.pause();
      }
    }
    const step = 1000 / tiers[this.tier][1];
    this.deadline = this.previous === null || now - this.deadline > step * .5
      ? now + step : this.deadline + step;
    this.previous = now;
    return this.seconds % 8;
  }
}
