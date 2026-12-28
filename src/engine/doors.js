// Melt patches on the floor of the mantle, where the rock is runny enough for something heavy to fall through into the core.
// They sit on the flanks of hot upwellings, as the ultra-low velocity zones seen by seismologists seem to, but are drawn
// larger than life. Like hazards.js this only reads the planet and has its own random numbers.
import { R_CMB } from './earth.js'; import { mulberry, randomDir, smooth } from './math.js';
const COUNT = 6, APART = 1500, GROW = 8, HIGH = 260; // km between doors, Myr to open or close, km of soft rock above each
export class Doors {
  constructor(seed = 5) { this.rng = mulberry(seed); this.list = []; }
  /** Upward speed of the rock 350 km above the floor, km/Myr, and how fast the floor itself streams past. */
  static site(e, d) { const a = R_CMB + 350, b = R_CMB + 20, o = e.flowAt(d[0] * a, d[1] * a, d[2] * a, [0, 0, 0]), up = o[0] * d[0] + o[1] * d[1] + o[2] * d[2]; e.flowAt(d[0] * b, d[1] * b, d[2] * b, o); const r = o[0] * d[0] + o[1] * d[1] + o[2] * d[2]; return { up, slide: Math.hypot(o[0] - r * d[0], o[1] - r * d[1], o[2] - r * d[2]) }; }
  update(e, dt) {
    const fresh = !this.list.length;
    for (const q of this.list) { const s = Doors.site(e, q.d); q.fed = s.up > .3; q.open = Math.max(0, Math.min(1, q.open + (q.fed ? dt : -dt) / GROW)); }
    this.list = this.list.filter(q => q.open > 0 || q.fed);
    for (let i = 0; i < (fresh ? 4000 : 40) && this.list.length < COUNT; i++) {
      const d = randomDir(this.rng), s = Doors.site(e, d); if (s.up < 1 || s.slide < 5 || this.list.some(q => q.d[0] * d[0] + q.d[1] * d[1] + q.d[2] * d[2] > Math.cos(APART / R_CMB))) continue;
      this.list.push({ d, rad: 210 + 130 * this.rng(), open: fresh ? 1 : .02, fed: true });
    }
    return e.doors = this.list;
  }
  pack() { const o = new Float32Array(COUNT * 4); this.list.forEach((q, i) => o.set([...q.d, q.rad * Math.sqrt(q.open) / R_CMB], 4 * i)); return o; }
}
/** How soft the rock is at a point because of the door under it, 0 to 1. */
export function softness(doors, x, y, z) {
  const r = Math.hypot(x, y, z), h = r - R_CMB; if (h > HIGH || !doors.length) return 0; let best = 0;
  for (const q of doors) { const c = (x * q.d[0] + y * q.d[1] + z * q.d[2]) / r, a = Math.acos(Math.min(1, c)) * R_CMB, w = q.rad * Math.sqrt(q.open); if (a < w) best = Math.max(best, smooth(w, w * .7, a) * smooth(HIGH, HIGH * .4, Math.max(0, h))); }
  return best;
}
