// Where volcanoes and earthquakes are likely, read from the engine's state. It never writes to the engine, and has its
// own random numbers, so switching the display on or off cannot change how a planet evolves.
import { R, R_TOP } from './earth.js'; import { mulberry, mulTV, norm } from './math.js';
const ARCS = 95, HOT = 14;
export class Hazards {
  constructor() { this.rng = mulberry(99); this.vol = []; }
  world(e, v) { const m = e.plates[v.plate].R, a = v.m; return [m[0] * a[0] + m[1] * a[1] + m[2] * a[2], m[3] * a[0] + m[4] * a[1] + m[5] * a[2], m[6] * a[0] + m[7] * a[1] + m[8] * a[2]]; }
  rise(e, d) { const r = R - 260, o = e.flowAt(d[0] * r, d[1] * r, d[2] * r, [0, 0, 0]); return o[0] * d[0] + o[1] * d[1] + o[2] * d[2]; }
  update(e, dt) {
    const { rng } = this, arcs = [], fresh = !this.vol.length; // magma forms where a slab passes ~110 km depth, some 240 km behind the trench
    for (const c of e.contacts) if (c.kind === 'subduct' && c.loses && c.conv > 8) { const s = 240 / R; arcs.push({ d: norm(c.x.map((v, i) => v - c.n[i] * s)), q: c.q, conv: c.conv }); }
    this.vol = this.vol.filter(v => {
      const p = e.plates[v.plate]; if (!p?.alive || p.uid !== v.uid || !p.has[e.grid.index(...v.m)]) return false; const w = v.w = this.world(e, v);
      const fed = v.kind ? this.rise(e, w) > 1 : arcs.some(a => a.d[0] * w[0] + a.d[1] * w[1] + a.d[2] * w[2] > Math.cos(140 / R)); v.power += ((fed ? 1 : 0) - v.power) * (1 - Math.exp(-dt / (fed ? .6 : 1.5))); return v.power > .04 || fed;
    });
    const add = (d, id, kind, apart) => { const p = e.plates[id]; if (!p?.alive || this.vol.some(v => v.w[0] * d[0] + v.w[1] * d[1] + v.w[2] * d[2] > Math.cos(apart / R))) return; const m = mulTV(p.R, d); if (p.has[e.grid.index(...m)]) this.vol.push({ plate: id, uid: p.uid, m, w: d, kind, power: fresh ? 1 : .1, seed: rng() }); };
    const count = k => this.vol.reduce((s, v) => s + (v.kind === k), 0); const n = fresh ? 1500 : 60;
    for (let i = 0; i < n && arcs.length && count(0) < ARCS; i++) { const a = arcs[rng() * arcs.length | 0]; add(a.d, a.q, 0, 300); }
    for (let i = 0; i < n && count(1) < HOT; i++) { const z = 2 * rng() - 1, a = 2 * Math.PI * rng(), s = Math.sqrt(1 - z * z), d = [s * Math.cos(a), s * Math.sin(a), z]; if (this.rise(e, d) > 5) add(d, e.owner[e.grid.index(...d)], 1, 1200); } // above the strongest upwellings
    const out = new Float32Array(this.vol.length * 7); this.vol.forEach((v, i) => out.set([...v.m, v.plate, v.kind, v.power, v.seed], 7 * i)); return out;
  }
  /** A weighted sample of places where rock is breaking now: x, y, z (km), depth, strength 0..1. */
  quakes(e, n = 360) {
    const { rng } = this, out = [], C = e.contacts, w = c => (c.kind === 'subduct' ? 3 : c.kind === 'collide' ? 2 : .6) * Math.min(120, Math.abs(c.conv) + 6); if (!C.length) return new Float32Array(0);
    for (let k = 0; k < n * 40 && out.length < n * 5; k++) {
      if (rng() < .25 && e.nt) { const i = rng() * e.nt | 0, t = e.tr; if (t.sub[i] < 0 || t.m[i] <= 0) continue; const r = Math.hypot(t.x[i], t.y[i], t.z[i]), d = R - r; if (d > 60 && d < 690) out.push(t.x[i], t.y[i], t.z[i], d, .5 * rng()); continue; } // inside sinking slabs, never deeper than ~700 km
      const c = C[rng() * C.length | 0]; if (rng() * 380 > w(c)) continue; const s = (c.loses ? -1 : 1) * rng() * (c.kind === 'other' ? 15 : 110) / R, d = 5 + 30 * rng(), p = norm(c.x.map((v, i) => v + c.n[i] * s)); out.push(...p.map(v => v * (R - d)), d, c.kind === 'other' ? .35 * rng() : rng());
    }
    return new Float32Array(out);
  }
}
