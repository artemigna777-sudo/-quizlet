/** Случайная встреча отсчитывается только во время подходящего исследования. */
export class ScareClock {
  private remaining: number;

  constructor(private random = Math.random) { this.remaining = this.range(19, 42); }

  step(dt: number, eligible: boolean, appear: () => boolean) {
    if (!eligible) return;
    this.remaining -= dt;
    if (this.remaining > 0) return;
    this.remaining = appear() ? this.range(76, 138) : this.range(3, 8);
  }

  private range(min: number, max: number) { return min + (max - min) * this.random(); }
}
