// Chooses which volcanoes and earthquakes to show. In reality there would be millions per second at high warp, so above
// real time this draws a fixed, comfortable number, picked from where the physics says they are likely.
import { R } from './engine/earth.js';
const PER_SECOND = 6, REAL = 1 / 24; // at x1: about one magnitude-2-or-larger quake every 24 s, as on Earth
export class Fx {
  constructor(calm) { this.q = []; this.t = 0; this.due = 0; this.calm = calm; this.buf = new Float32Array(8 * 260); }
  update(dt, seg, plateNow, running, realTime) {
    this.shake = null; if (running) this.t += dt; const Q = seg.quakes, b = this.buf; let n = 0;
    if (running && Q.length) { this.due += dt * (realTime ? REAL : PER_SECOND * (this.calm ? .4 : 1)); for (; this.due > 1; this.due--) if (this.q.length < 24) { const i = 5 * (Math.random() * Q.length / 5 | 0), s = Q[i + 4], deep = Q[i + 3] > 60; const e = { p: [Q[i], Q[i + 1], Q[i + 2]], deep, s, size: realTime ? 60 : deep ? 90 + 130 * s : 110 + 330 * s * s, t: this.t, life: 1.1 + .8 * s }; this.q.push(e); this.shake = e; } if (Math.random() < .01) this.due = Math.min(this.due, 1); }
    this.q = this.q.filter(e => this.t - e.t < e.life);
    const by = new Map(seg.plates.map(p => [p.id, p])), rot = new Map(), v = seg.volcanoes;
    for (let i = 0; i < v.length && n < 230; i += 7) { const p = by.get(v[i + 3]); if (!p) continue; let M = rot.get(p.id); if (!M) rot.set(p.id, M = plateNow(p)); const [x, y, z] = [v[i], v[i + 1], v[i + 2]], seed = v[i + 6], T = (realTime ? 45 : 9) * (.7 + seed), f = (this.t / T + seed * 13) % 1, on = realTime ? .06 : .2;
      const e = f < on ? Math.sin(Math.PI * f / on) ** .7 : 0; b.set([(M[0] * x + M[1] * y + M[2] * z) * R, (M[3] * x + M[4] * y + M[5] * z) * R, (M[6] * x + M[7] * y + M[8] * z) * R, 0, v[i + 4], e * v[i + 5], v[i + 5] * .8, seed], 8 * n++); }
    for (const e of this.q) b.set([...e.p, e.size, e.deep ? 3 : 2, (this.t - e.t) / e.life, .35 + .5 * e.s, 0], 8 * n++);
    this.n = n;
  }
}
