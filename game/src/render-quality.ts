/** Разрешение подстраивается по нескольким секундам кадров, чтобы не метаться при повороте камеры. */
export class RenderQuality {
  private readonly heights: readonly number[];
  private tier: number;
  private elapsed = 0;
  private slow = 0;
  private frames = 0;
  private stableWindows = 0;

  constructor(private mobile: boolean) {
    this.heights = mobile ? [200, 236, 274, 314, 356] : [244, 300, 368, 420, 480];
    this.tier = mobile ? 2 : 4;
  }

  get height() { return this.heights[this.tier]; }
  get shadows() { return !this.mobile && this.tier >= 3; }

  sample(seconds: number): boolean {
    if (seconds > .7 || seconds <= 0) return false;
    this.elapsed += seconds;
    this.frames++;
    if (seconds > (this.mobile ? .047 : .035)) this.slow++;
    if (this.elapsed < 3.4) return false;
    const slow = this.slow / this.frames;
    const fps = this.frames / this.elapsed;
    this.resetWindow();
    if (slow > .23 || fps < (this.mobile ? 25 : 32)) {
      this.stableWindows = 0;
      if (this.tier === 0) return false;
      this.tier--;
      return true;
    }
    this.stableWindows = slow < .06 && fps >= (this.mobile ? 28 : 52) ? this.stableWindows + 1 : 0;
    if (this.stableWindows < 3 || this.tier === this.heights.length - 1) return false;
    this.stableWindows = 0;
    this.tier++;
    return true;
  }

  resetWindow() { this.elapsed = this.frames = this.slow = 0; }
}
