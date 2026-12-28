import { norm, cross } from '../engine/math.js'; import { R } from '../engine/earth.js';
const OUT = Math.tan(20 * Math.PI / 180);
/** Orbits the planet's centre, or a craft when `follow` is set. Units: planet radii. */
export class Camera {
  constructor() { this.az = .6; this.el = .35; this.dist = 3.1; this.t = { az: .6, el: .35, dist: 3.1 }; this.follow = null; this.f = { az: .4, el: .9, dist: .42 }; this.ft = { ...this.f }; this.blend = 0; this.tan = OUT; this.cabin = null; this.c = { az: 0, el: -.05, tan: .72 }; this.ct = { ...this.c }; }
  drag(dx, dy) { if (this.cabin) { this.ct.az += dx * .0032; this.ct.el = Math.max(-1.35, Math.min(1.2, this.ct.el + dy * .0032)); return; } const t = this.follow ? this.ft : this.t, k = this.follow ? .006 : .0045 * Math.min(1, (this.dist - .9) / 1.6); t.az -= dx * k; t.el = Math.max(-1.52, Math.min(1.52, t.el + dy * k)); }
  zoom(f) { if (this.cabin) { this.ct.tan = Math.min(1.1, Math.max(.35, this.ct.tan * f)); return; } if (this.follow) this.ft.dist = Math.min(4, Math.max(.018, this.ft.dist * f)); else this.t.dist = Math.min(9, Math.max(1.12, 1 + (this.t.dist - 1) * f)); }
  lookAt(d) { this.t.az = Math.atan2(d[1], d[0]); this.t.el = Math.max(-1.5, Math.min(1.5, Math.asin(d[2]))); while (this.t.az - this.az > Math.PI) this.az += 2 * Math.PI; while (this.t.az - this.az < -Math.PI) this.az -= 2 * Math.PI; }
  update(dt, aspect) {
    const k = 1 - Math.exp(-dt * 9); for (const a of ['az', 'el', 'dist']) { this[a] += (this.t[a] - this[a]) * k; this.f[a] += (this.ft[a] - this.f[a]) * k; } this.blend += ((this.follow ? 1 : 0) - this.blend) * (1 - Math.exp(-dt * 5)); if (this.blend < .001) this.blend = 0;
    for (const a of ['az', 'el', 'tan']) this.c[a] += (this.ct[a] - this.c[a]) * k; if (this.cabin) return this.inside(aspect); this.tan = OUT;
    if (this.follow) this.last = this.follow; const sp = (az, el) => [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)]; const wide = aspect < 1 ? 1 / aspect : 1;
    let pos = sp(this.az, this.el).map(v => v * this.dist * wide), tg = [0, 0, 0], up = [0, 0, 1];
    if (this.blend > 0 && this.last) {
      const c = this.last.map(v => v / R), u = norm(c), e = norm(cross(Math.abs(u[2]) < .95 ? [0, 0, 1] : [1, 0, 0], u)), n = cross(u, e), d = sp(this.f.az, this.f.el), b = this.blend; const q = c.map((v, i) => v + this.f.dist * (d[0] * e[i] + d[1] * n[i] + d[2] * u[i]));
      pos = pos.map((v, i) => v + b * (q[i] - v)); tg = tg.map((v, i) => v + b * (c[i] - v)); up = norm(up.map((v, i) => v + b * (u[i] - v))); if (Math.abs(this.f.el) > 1.4) up = n;
    }
    const fwd = norm(tg.map((v, i) => v - pos[i])), right = norm(cross(fwd, up)), U = cross(right, fwd), dd = Math.hypot(...pos.map((v, i) => v - tg[i]));
    this.lens(pos, fwd, right, U, Math.max(.0015, Math.min(dd * .1, .2)), 14 * wide, aspect); this.sun = norm(fwd.map((v, i) => -.62 * v - .52 * right[i] + .48 * U[i])); return this;
  }
  /** From the seat: `cabin` is the ship's position (km). The cabin's own axes are east, north, up. */
  inside(aspect) {
    this.tan = this.c.tan; const r = Math.hypot(...this.cabin) || 1, u = this.cabin.map(v => v / r), e = norm(cross(Math.abs(u[2]) < .95 ? [0, 0, 1] : [1, 0, 0], u)), n = cross(u, e), { az, el } = this.c;
    this.cf = [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)]; this.cr = norm(cross(this.cf, [0, 0, 1])); this.cu = cross(this.cr, this.cf); const W = q => e.map((v, i) => q[0] * v + q[1] * n[i] + q[2] * u[i]);
    this.lens(u.map(v => v * (r + 26) / R), W(this.cf), W(this.cr), W(this.cu), .0012, 6, aspect); this.sun = norm(W([.62, .3, .5])); return this;
  }
  /** Turn the view to face a world direction. */
  face(d) { const r = Math.hypot(...this.cabin) || 1, u = this.cabin.map(v => v / r), e = norm(cross(Math.abs(u[2]) < .95 ? [0, 0, 1] : [1, 0, 0], u)), n = cross(u, e), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; this.c.az = this.ct.az = Math.atan2(dot(d, n), dot(d, e)); this.c.el = this.ct.el = -.08; }
  lens(pos, fwd, right, U, near, far, aspect) {
    const T = this.tan;
    const x = 1 / (T * aspect), y = 1 / T, z = (far + near) / (near - far), w = 2 * far * near / (near - far), dt3 = a => -(a[0] * pos[0] + a[1] * pos[1] + a[2] * pos[2]);
    const V = [right, U, fwd.map(v => -v)], tr = [dt3(right), dt3(U), -dt3(fwd)];
    this.vp = new Float32Array([x * V[0][0], y * V[1][0], z * V[2][0], -V[2][0], x * V[0][1], y * V[1][1], z * V[2][1], -V[2][1], x * V[0][2], y * V[1][2], z * V[2][2], -V[2][2], x * tr[0], y * tr[1], z * tr[2] + w, -tr[2]]);
    Object.assign(this, { pos, fwd, right, up: U });
  }
  ray(nx, ny, aspect) { return norm(this.fwd.map((v, i) => v + nx * this.tan * aspect * this.right[i] + ny * this.tan * this.up[i])); }
  project(p, aspect) { const m = this.vp, w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]; return [(m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w, (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w, w]; }
}
