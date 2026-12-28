// Below the mantle: a ride through the liquid outer core (flow of km per YEAR) and then the solid inner core (cm per year again).
// The outer flow is a simple stand-in for what dynamo models find: tall columns lined up with the spin axis, and a slow
// drift around it. The inner core follows a published idea, not a settled one: it freezes on one side, melts on the other,
// and so its crystal creeps straight across. Whatever freezes in near the middle of the growing side passes near the centre.
import { R_CMB, R_ICB } from './earth.js'; import { mulberry, norm, smooth } from './math.js';
const YR = 1e6, COLS = 5, W = Math.PI / (R_CMB - R_ICB), LAYER = 150; // years per Myr, pairs of columns, km of dense iron over the melting side
const CREEP = 20, PULL = .12, HOLD = 400; // km/Myr the inner core moves; 1/Myr that full ballast draws the craft towards the centre; km from the centre where weight starts to beat the creep
export const GOAL = 80, GROW_ANGLE = 65 * Math.PI / 180; // km from the centre that counts; half-width of the growing side
export class Core {
  constructor(seed = 5) { const g = mulberry(seed + 77); const lon = 2 * Math.PI * g(); this.grow = norm([Math.cos(lon), Math.sin(lon), .5 * g() - .25]); this.ballast = 0; this.heading = 0; this.year = 0; this.where = 'none'; }
  enter(pos) { const r = Math.hypot(...pos); this.pos = pos.map(v => v * (R_CMB - 12) / r); this.vel = [0, 0, 0]; this.where = 'outer'; }
  angle(p) { const r = Math.hypot(...p) || 1; return Math.acos(Math.max(-1, Math.min(1, (p[0] * this.grow[0] + p[1] * this.grow[1] + p[2] * this.grow[2]) / r))); }
  /** Velocity in the liquid, km/yr, ballast and glide included. */
  flow(p, year, B, H) {
    const [x, y, z] = p, r = Math.hypot(x, y, z), s = Math.max(1, Math.hypot(x, y)), f = Math.atan2(y, x), q = Math.min(1, Math.max(0, (s - R_ICB) * W / Math.PI)), a = COLS * f + year * .004, S = Math.sin(Math.PI * q);
    let us = 6580 * COLS / s * Math.cos(a) * S, uf = -6580 * W * Math.sin(a) * Math.cos(Math.PI * q) * (s > R_ICB ? 1 : (s / R_ICB) ** 2) + 5 * (s > R_ICB ? Math.cos(Math.PI * q) : s / R_ICB), uz = s < R_ICB ? Math.sign(z) * 5 * (1 - (s / R_ICB) ** 2) : 3 * Math.sin(a) * S * z / R_CMB;
    const h = r - R_ICB, side = smooth(GROW_ANGLE + .06, GROW_ANGLE - .06, this.angle(p)), still = 1 - .85 * (1 - side) * smooth(LAYER * 1.6, LAYER, h); us *= still; uf *= still; uz *= still;
    const o = [x / s * us - y / s * uf, y / s * us + x / s * uf, uz], rad = -7 * B + 2.5 * side * smooth(300, 40, h), g = 5 * Math.abs(B) * still, E = Math.sin(H) * g, N = Math.cos(H) * g; // light iron streams off the growing side
    o[0] += x / r * rad - y / s * E - x * z / (s * r) * N; o[1] += y / r * rad + x / s * E - y * z / (s * r) * N; o[2] += z / r * rad + s / r * N; return o;
  }
  /** Move a state { pos, where, year } on by dt Myr. Returns what happened, if anything. */
  move(c, dt, B = this.ballast, H = this.heading) {
    if (c.where === 'outer') {
      const yrs = dt * YR, n = Math.min(400, Math.ceil(yrs / 2)) || 1, h = yrs / n;
      for (let i = 0; i < n; i++) {
        const v = this.flow(c.pos, c.year, B, H), u = this.flow(c.pos.map((p, k) => p + v[k] * h / 2), c.year + h / 2, B, H); let p = c.pos.map((q, k) => q + u[k] * h), r = Math.hypot(...p); c.year += h; const growing = this.angle(p) < GROW_ANGLE;
        if (growing && r < R_ICB + 2) { c.pos = p.map(v => v * (R_ICB - 1) / r); c.where = 'inner'; c.vel = this.grow.map(v => -v * CREEP); return 'frozen'; }
        const lo = growing ? 0 : R_ICB + LAYER * smooth(GROW_ANGLE, GROW_ANGLE + .12, this.angle(p)), lim = r < lo ? lo : r > R_CMB - 12 ? R_CMB - 12 : r; if (lim !== r) p = p.map(v => v * lim / r); c.vel = p.map((v, k) => (v - c.pos[k]) / h * YR); c.pos = p;
      } return null;
    }
    const n = Math.ceil(dt / .1) || 1, h = dt / n; let near = null;
    for (let i = 0; i < n; i++) { const r0 = Math.hypot(...c.pos), slip = CREEP * (1 - Math.max(0, B) * (1 - smooth(0, HOLD, r0))); /* near the middle a heavy hull holds its place while the crystal creeps past, so it settles at the centre */ c.vel = r0 < 1 && B > 0 ? [0, 0, 0] : c.pos.map((v, k) => -this.grow[k] * slip - v * PULL * B); c.pos = c.pos.map((v, k) => v + c.vel[k] * h); const r = Math.hypot(...c.pos); if (c.best === undefined || r < c.best) c.best = r; if (r < GOAL) near = 'centre'; else if (r > R_ICB + 1) { c.where = 'outer'; c.pos = c.pos.map(v => v * (R_ICB + LAYER) / r); c.best = undefined; return 'melted'; } } return near;
  }
  step(dt) { return this.move(this, dt); }
  /** Path if ballast and heading stay as they are, and how close it comes to the centre (km), if it gets frozen in. */
  forecast(years = 900) {
    const c = { pos: this.pos, vel: this.vel, where: this.where, year: this.year, best: this.best }, out = [...c.pos];
    if (c.where === 'outer') for (let t = 0; t < years; t += 6) { const e = this.move(c, 6 / YR); out.push(...c.pos); if (e) break; }
    let miss = null; if (c.where === 'inner') { c.best = undefined; for (let t = 0; t < 130; t += 1) { const e = this.move(c, 1); if (e === 'melted') break; out.push(...c.pos); if (e) break; } miss = c.best ?? null; } return { pts: Float32Array.from(out), miss };
  }
}
