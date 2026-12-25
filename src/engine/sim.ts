/** Everything that changes over time: the light of the four pages, the wind, and the fog on the glass. */

type V4 = [number, number, number, number];

/** Colours are linear. The comments name what the fourth number does. */
interface Mood {
  sun: V4; // direction towards the light, strength
  sunCol: V4; // translucency of the petals
  sky: V4; // haze density
  ground: V4; // exposure
  haze: V4; // fog on the pane
  top: V4; // rain
  mid: V4; // fireflies
  low: V4; // saturation
  glow: V4; // x, y, size, strength
  glowCol: V4; // wind
}

export const MOODS: Mood[] = [
  { // first light
    sun: [-0.78, 0.5, 0.3, 3.3], sunCol: [1, 0.68, 0.42, 1], sky: [0.42, 0.36, 0.56, 0.5], ground: [0.28, 0.15, 0.2, 1],
    haze: [0.93, 0.62, 0.6, 0.62], top: [0.34, 0.27, 0.56, 0], mid: [0.96, 0.5, 0.4, 0], low: [0.3, 0.17, 0.2, 1.14],
    glow: [-0.42, 0.62, 0.42, 1.5], glowCol: [1, 0.66, 0.34, 0.85],
  },
  { // noon
    sun: [0.42, 0.8, 0.42, 2.5], sunCol: [1, 0.93, 0.78, 0.7], sky: [0.42, 0.6, 0.84, 0.2], ground: [0.26, 0.34, 0.14, 0.86],
    haze: [0.8, 0.9, 0.84, 0.42], top: [0.22, 0.5, 0.82, 0], mid: [0.66, 0.84, 0.86, 0], low: [0.42, 0.6, 0.26, 1.12],
    glow: [0.34, 0.95, 0.3, 1.6], glowCol: [1, 0.95, 0.75, 1],
  },
  { // rain
    sun: [-0.2, 0.9, 0.35, 1.1], sunCol: [0.74, 0.9, 0.86, 0.55], sky: [0.34, 0.47, 0.46, 0.7], ground: [0.1, 0.17, 0.13, 1.05],
    haze: [0.24, 0.38, 0.35, 0.5], top: [0.3, 0.42, 0.42, 1], mid: [0.2, 0.34, 0.3, 0], low: [0.045, 0.12, 0.085, 1.02],
    glow: [0.1, 0.9, 0.6, 0.25], glowCol: [0.7, 0.9, 0.86, 1.5],
  },
  { // moon
    sun: [0.5, 0.62, 0.3, 2.1], sunCol: [0.46, 0.62, 1, 0.8], sky: [0.1, 0.14, 0.32, 0.4], ground: [0.035, 0.035, 0.08, 1.15],
    haze: [0.05, 0.085, 0.2, 0.5], top: [0.012, 0.025, 0.09, 0], mid: [0.045, 0.085, 0.21, 1], low: [0.01, 0.018, 0.05, 1.05],
    glow: [0.22, 0.62, 0.1, 2.6], glowCol: [0.72, 0.84, 1, 0.65],
  },
];

const KEYS = ['sun', 'sunCol', 'sky', 'ground', 'haze', 'top', 'mid', 'low', 'glow', 'glowCol'] as const;
const flat = (m: Mood) => Float32Array.from(KEYS.flatMap((k) => m[k]));

export const UNIFORM_FLOATS = 4 * (5 + KEYS.length);
export const FOG_H = 208;
export const fogWidth = (wide: boolean) => (wide ? 320 : 96);
const CHANGE = 2.2; // seconds from one light to the next
const FOG_BACK = 16; // seconds until a wiped place is foggy again

export class Sim {
  time = 0;
  page = 0;
  /** size · eye · wind · light right · light up · the mood */
  readonly uniforms = new Float32Array(UNIFORM_FLOATS);
  private readonly fogW: number;
  readonly wiped: Uint8Array;
  private clear: Float32Array;
  private from = flat(MOODS[0]);
  private now = flat(MOODS[0]);
  private to = flat(MOODS[0]);
  private change = 1;
  private lean = 0;
  private push = 0;
  /** Wind that has not reached the branches yet. Given all at once, it would jerk them. */
  private gust = 0;
  private windTime = 0;

  constructor(wide = false) {
    this.fogW = fogWidth(wide);
    this.wiped = new Uint8Array(this.fogW * FOG_H);
    this.clear = new Float32Array(this.fogW * FOG_H);
  }

  show(page: number, instantly = false) {
    const way = Math.sign(page - this.page) || 1;
    this.page = page;
    this.from.set(this.now);
    this.to = flat(MOODS[page]);
    this.change = instantly ? 1 : 0;
    if (!instantly) this.gust -= way * 2.4;
  }

  /** Wipes the fog along a line. Points go from 0 to 1 across the screen. */
  wipe(x0: number, y0: number, x1: number, y1: number, aspect: number, radius = 0.036) {
    const FOG_W = this.fogW;
    const steps = Math.max(1, Math.ceil(Math.hypot((x1 - x0) * aspect, y1 - y0) / (radius * 0.4)));
    const rx = (radius / aspect) * FOG_W, ry = radius * FOG_H;
    for (let s = 1; s <= steps; s++) {
      const cx = (x0 + ((x1 - x0) * s) / steps) * FOG_W, cy = (y0 + ((y1 - y0) * s) / steps) * FOG_H;
      for (let y = Math.max(0, Math.floor(cy - ry * 1.3)); y < Math.min(FOG_H, cy + ry * 1.3); y++)
        for (let x = Math.max(0, Math.floor(cx - rx * 1.3)); x < Math.min(FOG_W, cx + rx * 1.3); x++) {
          const d = Math.hypot((x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry), k = Math.min(Math.max((1.25 - d) / 0.5, 0), 1);
          const i = y * FOG_W + x;
          this.clear[i] = Math.max(this.clear[i], k * k * (3 - 2 * k));
        }
    }
    this.gust += (x1 - x0) * 1.2;
  }

  step(dt: number, aspect: number) {
    dt = Math.min(dt, 0.05);
    this.time += dt;
    this.change = Math.min(1, this.change + dt / CHANGE);
    const k = this.change, e = k * k * k * (k * (6 * k - 15) + 10);
    for (let i = 0; i < this.now.length; i++) this.now[i] = this.from[i] + (this.to[i] - this.from[i]) * e;

    const blow = this.gust * Math.min(1, dt * 5);
    this.gust -= blow;
    this.push += blow + (-this.lean * 7 - this.push * 2.1) * dt;
    this.lean += this.push * dt;
    const wind = this.now[KEYS.indexOf('glowCol') * 4 + 3];
    this.windTime += dt * (0.75 + 0.25 * wind);

    const back = dt / FOG_BACK;
    for (let i = 0; i < this.clear.length; i++) {
      this.clear[i] = Math.max(0, this.clear[i] - back);
      this.wiped[i] = Math.min(1, this.clear[i] * 1.6) * 255;
    }

    const u = this.uniforms, t = this.time;
    u.set([aspect, t], 2);
    u.set([Math.sin(t * 0.21) * 0.16, Math.sin(t * 0.17 + 1) * 0.07, 3.2, this.windTime], 4);
    u.set([wind, this.lean, 0, 0], 8);

    const s = this.now, l = Math.hypot(s[0], s[1], s[2]);
    const L = [s[0] / l, s[1] / l, s[2] / l];
    const rl = Math.hypot(L[2], L[0]) || 1, r = [L[2] / rl, 0, -L[0] / rl];
    // The shadow map has to reach the branches at the sides of a wide screen.
    u.set([...r, Math.max(1.75, aspect + 0.7)], 12);
    u.set([L[1] * r[2], L[2] * r[0] - L[0] * r[2], -L[1] * r[0], 0], 16);
    u.set(s, 20);
    u.set(L, 20);
  }
}
