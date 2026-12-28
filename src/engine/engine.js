// The planet: rigid plates riding on, and driven by, a convecting mantle.
//   torque balance -> plate rotations -> mantle flow -> move rock -> resolve overlaps (subduction) and gaps (ridges)
import { softness } from './doors.js'; import { R, R_CMB, R_TOP, LITHO, G, RHO_ALPHA_DT, KAPPA, MS_TO_KMMYR, expansivity, geotherm, premDensity, pressure, layerName } from './earth.js';
import { mulberry, randomDir, smooth, norm, cross, rotMat, matMul, mulMV, mulTV, orthonormalize, fbm, solveDense } from './math.js';
import { CubeGrid } from './cubegrid.js'; import { SphHarm } from './sphharm.js'; import { Stokes } from './stokes.js';

export const MAX_PLATES = 16, FAST_DT = 2; // longest step, Myr, used only at the highest warps
const ENCLAVE = .01; // share of the globe below which a patch walled in by one plate joins it
const SHELF = 32; // km of crust at which a shelf built from sediment stops growing, just awash
const NAMES = ['Aurelia', 'Borealis', 'Cindermark', 'Dorne', 'Eostre', 'Farrow', 'Galene', 'Hesper', 'Ithaca', 'Jorvik', 'Kestrel', 'Lethe', 'Meridia', 'Nacre', 'Orison', 'Pelagos', 'Quill', 'Rhea', 'Sable', 'Tamsin', 'Umbra', 'Vesper', 'Wrack', 'Xanthe', 'Yarrow', 'Zephyra'];
const MAX_TR = 260000, MAX_SPEED = 180, CONT = 22; // tracers; km/Myr (18 cm/yr); km of crust that floats
const OCEAN_CRUST = 7, CONT_CRUST = 36;
export const FRICTION = { subduct: 1.6e21, collide: 6e22, other: 3e20 }; // Pa s, resisting stress x width / velocity, per metre of boundary
const RIDGE_PUSH = 2.5e12, SLAB_GUIDE = 0.35;       // N/m; share of upper-mantle slab weight pulling directly on its plate
const Q_CMB = 9e12, HOT_DT = 280, CP = 1200;         // W of core heat carried by plumes; K
const MAX_CRUST = 90000, CRUST_LIFE = 55; // patches of sunken sea floor drawn as a surface; Myr until the last trace has dissolved
const SEEDED = 9000, MARKERS = 36000; // flow streaks: the first SEEDED are saved and draw on the planet's random numbers, the rest have their own, so their count never changes the planet
const MAX_BAND = 90000;

/** Dip of a subducting slab (rad) against depth: bends from shallow at the trench to steep below ~150 km. */
export const slabDip = d => (12 + 43 * smooth(0, 150, d)) * Math.PI / 180;
/** How strongly the slab still acts as a rigid extension of its plate, 1 at the trench to 0 in the lower mantle. */
export const slabCoupling = d => 1 - smooth(250, 700, d);

const GLIDE = 6; // km/Myr along the heading at full ballast
export class Engine {
  constructor({ seed = 7, n = 192, lmax = 32, shared = false } = {}) { this.ballast = 0; this.heading = 0; this.doors = []; /* set from outside; neither touches the planet */
    const F32 = k => new Float32Array(shared ? new SharedArrayBuffer(4 * k) : k), F64 = k => new Float64Array(shared ? new SharedArrayBuffer(8 * k) : k), I8 = k => new Int8Array(shared ? new SharedArrayBuffer(k) : k); this.pool = null; const U8 = k => new Uint8Array(shared ? new SharedArrayBuffer(k) : k);
    this.blank = () => { const c = this.grid.cells; return { has: U8(c), birth: F32(c), thick: F32(c), flex: F32(c) }; }; // one plate's raster
    this.newBands = () => Array.from({ length: MAX_PLATES }, () => new Int32Array(shared ? new SharedArrayBuffer(8 * (MAX_BAND + 1)) : 2 * (MAX_BAND + 1)));
    this.rng = mulberry(seed); this.mkRng = mulberry(seed + 9173); this.seed = seed; this.dt = 0.5; this.time = 0; this.stepNo = 0;
    this.grid = new CubeGrid(n); this.sh = new SphHarm(lmax, 48, 128); this.st = new Stokes(lmax, 33);
    this.owner = I8(this.grid.cells); this.nearMap = new Int32Array(shared ? new SharedArrayBuffer(4 * this.grid.cells) : this.grid.cells); this.plates = []; this.nextName = 0; this.lastRift = -100;
    this.nt = 0; this.tr = { x: F32(MAX_TR), y: F32(MAX_TR), z: F32(MAX_TR), m: F32(MAX_TR), sub: I8(MAX_TR), over: I8(MAX_TR), age: F32(MAX_TR) };
    // Sunken sea floor, one patch per raster cell. Drawn only: it has no weight and nothing in the physics reads it.
    this.nc = 0; this.cr = { x: F32(MAX_CRUST), y: F32(MAX_CRUST), z: F32(MAX_CRUST), age: F32(MAX_CRUST), elev: F32(MAX_CRUST), uid: new Int32Array(MAX_CRUST), cell: new Int32Array(MAX_CRUST), sub: I8(MAX_CRUST), over: I8(MAX_CRUST) }; this.nextUid = 1;
    this.mk = F32(MARKERS * 3); this.mkLife = F32(MARKERS);
    const { nlat, nlon, nlm } = this.sh, nr = this.st.nr;
    this.vel = F32(nr * nlat * nlon * 3); this.load = new Float32Array(nr * nlat * nlon);
    this.gridDirs = new Float64Array(nlat * nlon * 9);
    for (let j = 0, k = 0; j < nlat; j++) for (let i = 0; i < nlon; i++, k += 9) {
      const t = this.sh.theta[j], p = 2 * Math.PI * i / nlon, a = Math.sin(t), c = Math.cos(t), s = Math.sin(p), o = Math.cos(p);
      this.gridDirs.set([a * o, a * s, c, c * o, c * s, -a, -s, o, 0], k);
    }
    const mk = () => Array.from({ length: nr }, () => F64(nlm)); this.lc = mk(); this.ls = mk(); this.surf = Array.from({ length: 4 }, () => F64(nlm)); // harmonics of the load and of the plate motion
    this.chi = F32(MAX_PLATES * nlat * nlon); this.bas = F64(MAX_PLATES * 12 * nlm);
    this.craft = null; this.events = []; this.stats = {}; this.contacts = [];
  }

  // ---------------------------------------------------------------- setup
  newPlate() {
    const used = new Set(this.plates.filter(p => p.alive).map(p => p.id)); let id = 0; while (used.has(id)) id++;
    if (id >= MAX_PLATES) return null;
    const p = this.plates[id] || this.blank();
    p.has.fill(0); Object.assign(p, { id, uid: this.nextUid++, alive: true, R: [1, 0, 0, 0, 1, 0, 0, 0, 1], w: [0, 0, 0], count: 0, area: 0, name: NAMES[this.nextName++ % NAMES.length] });
    this.plates[id] = p; return p;
  }
  generate(count = 12) {
    const { grid, rng } = this, seeds = [];
    while (seeds.length < count) { const d = randomDir(rng); if (seeds.every(s => s[0] * d[0] + s[1] * d[1] + s[2] * d[2] < Math.cos(0.55 - 0.0004 * seeds.length))) seeds.push(d); }
    for (let i = 0; i < count; i++) { const p = this.newPlate(); p.bias = 0.25 * rng(); }
    const nuclei = Array.from({ length: 7 }, () => ({ d: randomDir(rng), s: 0.35 + 0.35 * rng() })), S = this.seed * 100;
    for (let c = 0; c < grid.cells; c++) {
      const x = grid.dir[3 * c], y = grid.dir[3 * c + 1], z = grid.dir[3 * c + 2];
      const wx = x + .22 * fbm(x * 3, y * 3, z * 3, S + 1), wy = y + .22 * fbm(x * 3, y * 3, z * 3, S + 11), wz = z + .22 * fbm(x * 3, y * 3, z * 3, S + 21);
      let b = -9, o = 0; seeds.forEach((s, i) => { const v = s[0] * wx + s[1] * wy + s[2] * wz + this.plates[i].bias; if (v > b) { b = v; o = i; } });
      let k = -9; for (const n of nuclei) k = Math.max(k, n.s - Math.acos(Math.min(1, n.d[0] * x + n.d[1] * y + n.d[2] * z)));
      k += 0.35 * fbm(x * 2.5, y * 2.5, z * 2.5, S + 31, 5);
      const p = this.plates[o]; p.has[c] = 1; p.count++; this.owner[c] = o;
      p.thick[c] = k > 0 ? 30 + 9 * Math.min(1, k * 6) : OCEAN_CRUST; p.birth[c] = k > 0 ? -900 : -70 - 60 * fbm(x * 2, y * 2, z * 2, S + 41); p.flex[c] = 0;
    }
    for (const p of this.plates) { const a = randomDir(rng), s = (35 + 25 * rng()) / R; p.w = a.map(v => v * s); }
    for (let i = 0; i < MARKERS; i++) this.respawnMarker(i, true);
    this.resolve(0); return this;
  }
  /** Start from motion imposed at typical speeds, build up slabs, then let the slabs drive. */
  spinup(myr = 220, kinematic = 60, progress = () => { }) {
    const t0 = this.time; while (this.time - t0 < myr) { this.imposed = this.time - t0 < kinematic; this.step(); progress((this.time - t0) / myr); }
    this.imposed = false; const s = this.time; this.time = 0;                     // re-zero the clock
    for (const p of this.plates) for (let c = 0; c < this.grid.cells; c++) p.birth[c] -= s; this.lastRift -= s; this.stats.prev = null; return this;
  }

  // ---------------------------------------------------------------- fields
  plateVel(p, x, y, z, o) { const w = p.w; o[0] = w[1] * z - w[2] * y; o[1] = w[2] * x - w[0] * z; o[2] = w[0] * y - w[1] * x; return o; }
  cellAt(p, x, y, z) { const m = p.R; return this.grid.index(m[0] * x + m[3] * y + m[6] * z, m[1] * x + m[4] * y + m[7] * z, m[2] * x + m[5] * y + m[8] * z); }
  /** Mantle velocity (km/Myr) at a point (km), trilinear on the spectral solver's output grid. */
  flowAt(x, y, z, o) {
    const { nlat, nlon } = this.sh, nr = this.st.nr, r = Math.sqrt(x * x + y * y + z * z) || 1;
    let a = (r - R_CMB) / (R_TOP - R_CMB) * (nr - 1); a = a < 0 ? 0 : a > nr - 1.001 ? nr - 1.001 : a;
    let b = Math.acos(z / r) / Math.PI * (nlat + .5) - .75; b = b < 0 ? 0 : b > nlat - 1.001 ? nlat - 1.001 : b;
    let c = Math.atan2(y, x) / (2 * Math.PI) * nlon; if (c < 0) c += nlon;
    const i = a | 0, j = b | 0; let k = c | 0; a -= i; b -= j; c -= k; if (k >= nlon) k = 0; const k1 = k + 1 === nlon ? 0 : k + 1, V = this.vel;
    const p = (i * nlat + j) * nlon, q = p + nlon, d = nlat * nlon * 3, A = 3 * (p + k), B = 3 * (p + k1), C = 3 * (q + k), D = 3 * (q + k1);
    const wa = (1 - b) * (1 - c), wb = (1 - b) * c, wc = b * (1 - c), wd = b * c;
    for (let e = 0; e < 3; e++) {
      const lo = wa * V[A + e] + wb * V[B + e] + wc * V[C + e] + wd * V[D + e], hi = wa * V[A + d + e] + wb * V[B + d + e] + wc * V[C + d + e] + wd * V[D + d + e];
      o[e] = lo + a * (hi - lo);
    }
    return o;
  }
  /** The flow on one whole sphere, for charts: velocity at radius r, and how fast rock rises or sinks there. Right at the lid and the core nothing can cross, so that part is read a little way in. */
  shell(r) {
    const { nlat, nlon } = this.sh, nr = this.st.nr, V = this.vel, D = this.gridDirs, n = nlat * nlon, o = new Float32Array(4 * n), lev = q => { const a = Math.min(nr - 1.001, Math.max(0, (q - R_CMB) / (R_TOP - R_CMB) * (nr - 1))); return [a | 0, a % 1]; };
    const [i, a] = lev(r), [j, b] = lev(Math.min(R_TOP - 200, Math.max(R_CMB + 250, r))), at = (l, f, q) => V[3 * n * l + q] * (1 - f) + V[3 * n * (l + 1) + q] * f; let s = 0, w = 0;
    for (let k = 0; k < n; k++) { let up = 0; for (let e = 0; e < 3; e++) { o[4 * k + e] = at(i, a, 3 * k + e); up += at(j, b, 3 * k + e) * D[9 * k + e]; } o[4 * k + 3] = up; const c = Math.hypot(D[9 * k], D[9 * k + 1]); s += up * up * c; w += c; }
    return { data: o, nlat, nlon, r, rms: Math.sqrt(s / w) };
  }
  /**
   * Velocity of rock inside a subducting slab. Near the trench the slab is a stiff tail of its plate, so it moves
   * at the convergence rate along its dip; deeper it softens and joins the surrounding mantle flow.
   */
  slabVel(x, y, z, sub, over, o) {
    const S = this.plates[sub], O = this.plates[over]; this.flowAt(x, y, z, o);
    if (sub < 0 || over < 0 || !S?.alive || !O?.alive) return 0;
    const r = Math.sqrt(x * x + y * y + z * z), w = slabCoupling(R - r); if (w <= 0) return 0;
    const f = R / r, a = this.plateVel(S, x * f, y * f, z * f, T1), b = this.plateVel(O, x * f, y * f, z * f, T2);
    const dx = a[0] - b[0], dy = a[1] - b[1], dz = a[2] - b[2], s = Math.sqrt(dx * dx + dy * dy + dz * dz), d = slabDip(R - r), c = Math.cos(d), n = s * Math.sin(d) / r;
    o[0] += w * (b[0] + c * dx - n * x - o[0]); o[1] += w * (b[1] + c * dy - n * y - o[1]); o[2] += w * (b[2] + c * dz - n * z - o[2]);
    return w;
  }

  // ---------------------------------------------------------------- dynamics
  /** Add tracers i0..i1 to the mass grid L, and the share of slab weight that hangs on plates to `pull`. */
  depositRange(i0, i1, L, pull) {
    const { tr } = this, { nlat, nlon } = this.sh, nr = this.st.nr, oneNode = nlat * nlon, dr = (R_TOP - R_CMB) / (nr - 1);
    for (let i = i0; i < i1; i++) {
      const x = tr.x[i], y = tr.y[i], z = tr.z[i], r = Math.sqrt(x * x + y * y + z * z), E = expansivity(r); let m = tr.m[i] * E;
      const s = tr.sub[i], ov = tr.over[i];
      if (s >= 0 && ov >= 0) {                                                 // part of the slab's weight hangs on its plate
        const S = this.plates[s], O = this.plates[ov], w = slabCoupling(R - r) * SLAB_GUIDE;
        if (S?.alive && O?.alive && w > 0) {
          const f = R / r, a = this.plateVel(S, x * f, y * f, z * f, T1), b = this.plateVel(O, x * f, y * f, z * f, T2), dx = a[0] - b[0], dy = a[1] - b[1], dz = a[2] - b[2], q = Math.hypot(dx, dy, dz);
          if (q > 1) { const F = m * w * G * Math.sin(slabDip(R - r)) * 1000 / q; pull[3 * s] += F * (y * dz - z * dy); pull[3 * s + 1] += F * (z * dx - x * dz); pull[3 * s + 2] += F * (x * dy - y * dx); m *= 1 - w; }
        }
      }
      let a = (r - R_CMB) / dr; if (a > nr - 1) continue; if (a < 0) a = 0;
      let b = Math.acos(z / r) / Math.PI * (nlat + .5) - .75; b = b < 0 ? 0 : b > nlat - 1.001 ? nlat - 1.001 : b; let c = Math.atan2(y, x) / (2 * Math.PI) * nlon; if (c < 0) c += nlon;
      const ii = Math.min(nr - 2, a | 0), j = b | 0; let k = c | 0; a -= ii; b -= j; c -= k; if (k >= nlon) k = 0; const k1 = k + 1 === nlon ? 0 : k + 1, p = (ii * nlat + j) * nlon;
      for (let e = 0; e < 2; e++) { const g = m * (e ? a : 1 - a), q = p + e * oneNode; L[q + k] += g * (1 - b) * (1 - c); L[q + k1] += g * (1 - b) * c; L[q + nlon + k] += g * b * (1 - c); L[q + nlon + k1] += g * b * c; }
    }
  }
  solveFlow() {
    const { sh, st, tr } = this, { nlat, nlon, nlm } = sh, nr = st.nr, L = this.load, dr = (R_TOP - R_CMB) / (nr - 1); L.fill(0);
    // 1. rock density anomalies -> load on the grid (mass per node, then per volume)
    const oneNode = nlat * nlon, flat = this.pull ||= new Float64Array(3 * MAX_PLATES); flat.fill(0);
    if (this.pool) this.pool.deposit(L, flat); else this.depositRange(0, this.nt, L, flat); const pull = Array.from({ length: MAX_PLATES }, (_, i) => flat.subarray(3 * i, 3 * i + 3));
    for (let i = 0; i < nr; i++) for (let j = 0; j < nlat; j++) {
      const v = 1 / (st.r[i] ** 2 * dr * (i === 0 || i === nr - 1 ? .5 : 1) * sh.w[j] * 2 * Math.PI / nlon * 1e9), o = (i * nlat + j) * nlon; for (let k = 0; k < nlon; k++) L[o + k] *= v;
    }
    for (let i = 0; i < nr; i++) sh.analyze(L, i * oneNode, this.lc[i], this.ls[i]);
    // 2. shear traction of the buoyancy-driven flow on a motionless lid
    const fc = new Float64Array(nlm), fs = new Float64Array(nlm);
    for (let q = 1; q < nlm; q++) { const o = sh.l[q] * nr; for (let j = 0; j < nr; j++) { fc[q] += st.Kf[o + j] * this.lc[j][q]; fs[q] += st.Kf[o + j] * this.ls[j][q]; } }
    // 3. plate rotations at which every plate feels zero net torque (Ricard & Vigny 1989)
    this.solvePlates(fc, fs, pull);
    // 4. full flow = buoyancy part + part dragged by the moving plates
    const [sc, ss, tc, ts] = this.surf, N = oneNode; for (const a of this.surf) a.fill(0);
    for (const p of this.plates) if (p.alive) for (let e = 0; e < 3; e++) { const b = p.basis[e], w = p.w[e] * R_TOP; for (let q = 1; q < nlm; q++) { sc[q] += w * b[0][q]; ss[q] += w * b[1][q]; tc[q] += w * b[2][q]; ts[q] += w * b[3][q]; } }
    const up = this.pool ? this.pool.layers() : this.layerRange(0, nr);
    this.stats.mantleRms = Math.sqrt(up / (N * nr)) / 10;
  }
  /** Velocity of radial layers i0..i1 from the load and surface-motion harmonics; returns the summed square of radial speed. */
  layerRange(i0, i1) {
    const { sh, st } = this, { nlat, nlon, nlm } = sh, nr = st.nr, N = nlat * nlon, [sc, ss, tc, ts] = this.surf, z = k => new Float64Array(k), { rc, rs, hc, hs, wc, ws, vr, vt, vp } = this.lw ||= { rc: z(nlm), rs: z(nlm), hc: z(nlm), hs: z(nlm), wc: z(nlm), ws: z(nlm), vr: z(N), vt: z(N), vp: z(N) };
    const D = this.gridDirs, V = this.vel; let up = 0;
    for (let i = i0; i < i1; i++) {
      for (let q = 1; q < nlm; q++) {
        const l = sh.l[q], o = l * nr * nr + i * nr, t = l * nr + i; let a = st.Sr[t] * sc[q], b = st.Sr[t] * ss[q], c = st.Sh[t] * sc[q], d = st.Sh[t] * ss[q];
        for (let j = 0; j < nr; j++) { const u = this.lc[j][q], v = this.ls[j][q], g = st.Kr[o + j], h = st.Kh[o + j]; a += g * u; b += g * v; c += h * u; d += h * v; }
        const f = l > 24 ? 1 - (l - 24) / 12 : 1;                              // soften the spectral cut-off
        rc[q] = a * f; rs[q] = b * f; hc[q] = c * f; hs[q] = d * f; wc[q] = st.St[t] * tc[q] * f; ws[q] = st.St[t] * ts[q] * f;
      }
      sh.synthesizeVec(rc, rs, hc, hs, wc, ws, vr, vt, vp, 0);
      for (let k = 0, d = 0, o = i * N * 3; k < N; k++, d += 9, o += 3) { const a = vr[k], b = vt[k], c = vp[k]; V[o] = a * D[d] + b * D[d + 3] + c * D[d + 6]; V[o + 1] = a * D[d + 1] + b * D[d + 4] + c * D[d + 7]; V[o + 2] = a * D[d + 2] + b * D[d + 5]; up += a * a; }
    }
    return up;
  }
  basisOf(id, e, h) { const n = this.sh.nlm, o = ((id * 3 + e) * 4 + h) * n; return this.bas.subarray(o, o + n); }
  /** Harmonics of unit rotations about x, y, z for the i0..i1-th live plates. */
  basisRange(i0, i1) {
    const { sh } = this, N = sh.nlat * sh.nlon, D = this.gridDirs, P = this.plates.filter(p => p.alive), { vt, vp } = this.bw ||= { vt: new Float64Array(N), vp: new Float64Array(N) };
    for (let i = i0; i < i1; i++) for (let e = 0, id = P[i].id; e < 3; e++) {
      const c = this.chi.subarray(id * N, (id + 1) * N); for (let k = 0, d = 0; k < N; k++, d += 9) { vt[k] = -c[k] * D[d + 6 + e]; vp[k] = c[k] * D[d + 3 + e]; } // e × r along θ̂ and φ̂
      sh.analyzeVec(vt, vp, ...[0, 1, 2, 3].map(h => this.basisOf(id, e, h)));
    }
  }
  solvePlates(fc, fs, pull) {
    const { sh, st, grid } = this, { nlat, nlon, nlm } = sh, N = nlat * nlon, D = this.gridDirs, P = this.plates.filter(p => p.alive), n = 3 * P.length, a2 = (R_TOP * 1000) ** 2;
    this.chi.fill(0); const chi = new Map(P.map(p => [p.id, this.chi.subarray(p.id * N, (p.id + 1) * N)])), dp = Math.PI / nlon / 2, dt = Math.PI / nlat / 4;
    for (let k = 0; k < N; k++) for (let s = 0; s < 4; s++) {                    // plate coverage of each node, 4 samples
      const d = 9 * k, u = s & 1 ? dt : -dt, v = s & 2 ? dp : -dp, x = D[d] + u * D[d + 3] + v * D[d + 6], y = D[d + 1] + u * D[d + 4] + v * D[d + 7], z = D[d + 2] + u * D[d + 5];
      const c = chi.get(this.owner[grid.index(x, y, z)]); if (c) c[k] += .25;
    }
    if (this.pool) this.pool.basis(P.length); else this.basisRange(0, P.length);
    for (const p of P) p.basis = [0, 1, 2].map(e => [0, 1, 2, 3].map(h => this.basisOf(p.id, e, h)));
    if (this.imposed) return;
    const M = new Float64Array(n * n), b = new Float64Array(n), B = P.flatMap(p => p.basis), slot = {}; P.forEach((p, i) => slot[p.id] = 3 * i);
    for (let i = 0; i < n; i++) {
      const [ac, as, xc, xs] = B[i];
      for (let q = 1; q < nlm; q++) b[i] -= a2 * R_TOP * 1000 * sh.l[q] * (sh.l[q] + 1) * (ac[q] * fc[q] + as[q] * fs[q]);
      for (let j = 0; j <= i; j++) {
        const [cc, cs, yc, ys] = B[j]; let s = 0;
        for (let q = 1; q < nlm; q++) { const l = sh.l[q]; s += l * (l + 1) * (st.Zp[l] * (ac[q] * cc[q] + as[q] * cs[q]) + st.Zt[l] * (xc[q] * yc[q] + xs[q] * ys[q])); }
        M[i * n + j] = M[j * n + i] = s * a2 * R_TOP * R_TOP * 1000;            // N m per (rad/Myr)
      }
    }
    P.forEach((p, i) => { for (let e = 0; e < 3; e++) b[3 * i + e] += pull[p.id][e]; });
    for (const c of this.contacts) {                                            // ridge push and boundary friction
      const i = slot[c.p], j = slot[c.q]; if (i === undefined || j === undefined) continue; const { x, n: nn } = c, len = c.len * 1000;
      if (c.ridge) { const t = cross(x, nn), F = RIDGE_PUSH * len * R * 1000; for (let e = 0; e < 3; e++) b[i + e] += F * t[e]; }
      const K = .5 * FRICTION[c.kind] * len / MS_TO_KMMYR * R * R * 1000;
      for (let e = 0; e < 3; e++) for (let f = 0; f < 3; f++) { const v = K * ((e === f ? 1 : 0) - x[e] * x[f]); M[(i + e) * n + i + f] += v; M[(j + e) * n + j + f] += v; M[(i + e) * n + j + f] -= v; M[(j + e) * n + i + f] -= v; }
    }
    // The mantle cannot resist all plates turning together; fix that free mode to zero net rotation.
    const C = P.map(p => { const c = chi.get(p.id), o = new Float64Array(9); for (let k = 0; k < N; k++) if (c[k]) { const w = c[k] * sh.w[k / nlon | 0], d = 9 * k; for (let e = 0; e < 3; e++) for (let f = 0; f < 3; f++) o[3 * e + f] += w * ((e === f ? 1 : 0) - D[d + e] * D[d + f]); } return o; });
    let tr = 0, cc = 0; for (let i = 0; i < n; i++) tr += M[i * n + i]; for (const o of C) cc += o[0] * o[0] + o[4] * o[4] + o[8] * o[8]; const lam = 10 * tr / cc;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { let s = 0; for (let g = 0; g < 3; g++) s += C[i / 3 | 0][3 * g + i % 3] * C[j / 3 | 0][3 * g + j % 3]; M[i * n + j] += lam * s; }
    for (let i = 0; i < n; i++) if (!(M[i * n + i] > 1e-9 * tr / n)) M[i * n + i] += 1e-3 * tr / n; // a scrap too small to feel anything stays put until it is welded on
    solveDense(M, b, n, 1);
    const mix = 1 - Math.exp(-this.dt / 2);                                    // plates change course over ~2 Myr, not instantly
    P.forEach((p, i) => { p.w = p.w.map((v, e) => v + mix * (b[3 * i + e] - v)); const s = Math.hypot(...p.w) * R; if (s > MAX_SPEED) p.w = p.w.map(v => v * MAX_SPEED / s); });
  }

  // ---------------------------------------------------------------- transport
  advect(dt) {
    const { rng } = this; if (this.pool) this.pool.advect(dt); else { this.advectRange(0, this.nt, dt); this.markerRange(0, MARKERS, dt); this.crustRange(0, this.nc, dt); }
    // core heat loads the base of the mantle with hot rock; flow sweeps it into plumes
    const each = 5e16, energy = each / 3e-5 * CP;                       // tracer: kg of mass deficit, J carried
    let q = Q_CMB * 3.15576e13 * dt / energy; for (q = Math.floor(q) + (rng() < q % 1 ? 1 : 0); q > 0; q--) { const d = randomDir(rng), r = R_CMB + 40 + 120 * rng(); this.addTracer(d[0] * r, d[1] * r, d[2] * r, -each, -1, -1); }
  }
  advectRange(i0, i1, dt) {
    const { tr } = this, v = T3;
    for (let i = i0; i < i1; i++) {
      // slabs turn sharply near the trench, so they are never moved more than half a million years at a time
      let x = tr.x[i], y = tr.y[i], z = tr.z[i], w = 0; const parts = tr.sub[i] >= 0 ? Math.ceil(dt / .5) : 1, h = dt / parts;
      for (let k = 0; k < parts; k++) { w = this.slabVel(x, y, z, tr.sub[i], tr.over[i], v); x += v[0] * h; y += v[1] * h; z += v[2] * h; }
      if (w > 0 && w < 0.02) tr.sub[i] = -1;
      const r = Math.sqrt(x * x + y * y + z * z), hi = w > 0 ? R - 15 : R_TOP - 15, k = r > hi ? hi / r : r < R_CMB + 25 ? (R_CMB + 25) / r : 1;
      tr.x[i] = x * k; tr.y[i] = y * k; tr.z[i] = z * k; tr.age[i] += dt;
      tr.m[i] *= 1 - dt / (tr.age[i] > 150 ? 35 : tr.m[i] > 0 ? 170 : r > R_TOP - 120 ? 25 : 300);     // heat diffuses into the surrounding mantle
    }
  }
  /** Sea-floor patches ride the same slab velocity as the rock beneath them. */
  crustRange(i0, i1, dt) {
    const c = this.cr, v = T3, parts = Math.ceil(dt / .5), h = dt / parts;
    for (let i = i0; i < i1; i++) {
      let x = c.x[i], y = c.y[i], z = c.z[i], w = 0; for (let k = 0; k < parts; k++) { w = this.slabVel(x, y, z, c.sub[i], c.over[i], v); x += v[0] * h; y += v[1] * h; z += v[2] * h; }
      if (w > 0 && w < 0.02) c.sub[i] = -1; const r = Math.sqrt(x * x + y * y + z * z), k = r > R - 2 ? (R - 2) / r : r < R_CMB + 25 ? (R_CMB + 25) / r : 1; c.x[i] = x * k; c.y[i] = y * k; c.z[i] = z * k; c.age[i] += dt;
    }
  }
  addCrust(p, c, over, g, elev) { const i = this.nc, k = this.cr; if (i >= MAX_CRUST) return; k.x[i] = g[0]; k.y[i] = g[1]; k.z[i] = g[2]; k.age[i] = 0; k.elev[i] = elev; k.uid[i] = p.uid; k.cell[i] = c; k.sub[i] = p.id; k.over[i] = over; this.nc++; }
  markerRange(i0, i1, dt) {
    const v = T3;
    for (let i = i0; i < i1; i++) {
      const o = 3 * i, x = this.mk[o], y = this.mk[o + 1], z = this.mk[o + 2]; this.flowAt(x, y, z, v); this.mkLife[i] -= dt;
      const a = x + v[0] * dt, b = y + v[1] * dt, c = z + v[2] * dt, r = Math.sqrt(a * a + b * b + c * c), k = r > R_TOP ? R_TOP / r : r < R_CMB + 5 ? (R_CMB + 5) / r : 1;
      this.mk[o] = a * k; this.mk[o + 1] = b * k; this.mk[o + 2] = c * k;
    }
  }
  addTracer(x, y, z, m, sub, over) { const i = this.nt, t = this.tr; if (i >= MAX_TR) return; t.x[i] = x; t.y[i] = y; t.z[i] = z; t.m[i] = m; t.sub[i] = sub; t.over[i] = over; t.age[i] = 0; this.nt++; }
  respawnMarker(i, first) { const rng = i < SEEDED ? this.rng : this.mkRng, d = randomDir(rng), r = Math.cbrt(R_CMB ** 3 + rng() * (R_TOP ** 3 - R_CMB ** 3)); this.mk.set([d[0] * r, d[1] * r, d[2] * r], 3 * i); this.mkLife[i] = 60 + 120 * rng(); if (first) this.mkLife[i] *= rng(); }
  cull() {
    const t = this.tr; let cut = 1e15; if (this.nt > MAX_TR - 8000) cut = Float32Array.from(t.m.subarray(0, this.nt), Math.abs).sort()[20000]; // never refuse new slab: drop the faintest rock instead
    for (let i = this.nt - 1; i >= 0; i--) if (t.age[i] > 260 || Math.abs(t.m[i]) < cut) { const l = --this.nt; for (const k in t) t[k][i] = t[k][l]; }
    const c = this.cr; for (let i = this.nc - 1; i >= 0; i--) if (c.age[i] > CRUST_LIFE) { const l = --this.nc; for (const k in c) c[k][i] = c[k][l]; }
    for (let i = 0; i < MARKERS; i++) if (this.mkLife[i] <= 0) this.respawnMarker(i);
  }

  // ---------------------------------------------------------------- plate boundaries
  /** After plates moved: overlapping crust subducts or collides, uncovered mantle becomes new ocean floor. */
  resolve(dt) {
    const { grid, owner, plates, rng } = this, { cells, nb, dir } = grid, size = grid.size, now = this.time, W = [0, 0, 0], va = [0, 0, 0], vb = [0, 0, 0];
    this.contacts = []; const removed = []; let subArea = 0;
    // How far plates can have closed on each other since the last look, in cells; only that zone needs searching.
    let vmax = 0; for (const p of plates) if (p.alive) for (const q of plates) if (q.alive && q.id > p.id) vmax = Math.max(vmax, Math.hypot(p.w[0] - q.w[0], p.w[1] - q.w[1], p.w[2] - q.w[2])); const reach = Math.max(3, Math.ceil(vmax * dt / size) + 1), near = this.nearby(reach);
    this.polarity ||= {}; this.bands ||= this.newBands(); if (this.pool) this.pool.scan(reach, dt); else for (const p of plates) if (p.alive) this.scanPlate(p, reach, dt);
    for (const p of plates) if (p.alive) {
      const { has } = p, list = this.bands[p.id], nEdge = list[0], nBand = list[1];
      const kill = [], m = p.R;
      for (let bi = 0; bi < nBand; bi++) {
        const c = list[bi + 2], a = dir[3 * c], b = dir[3 * c + 1], d = dir[3 * c + 2]; W[0] = m[0] * a + m[1] * b + m[2] * d; W[1] = m[3] * a + m[4] * b + m[5] * d; W[2] = m[6] * a + m[7] * b + m[8] * d;
        const mask = near[grid.index(W[0], W[1], W[2])] & ~(1 << p.id); let q = null, e = -1; if (mask) for (const k of plates) if (mask >> k.id & 1 && k.alive) { const i = this.cellAt(k, W[0], W[1], W[2]); if (k.has[i]) { q = k; e = i; break; } }
        // direction into this plate, from which neighbours are present (two rings) around its nearest edge
        const isEdge = bi < nEdge; if (!q && !isEdge) continue;
        const ec = list[2 + MAX_BAND + bi], ea = dir[3 * ec], eb = dir[3 * ec + 1], ed = dir[3 * ec + 2]; let nx = 0, ny = 0, nz = 0; for (let o = 0; o < 8; o++) { const g = nb[8 * ec + o]; for (let o2 = 0; o2 < 8; o2 += 2) { const h = nb[8 * g + o2]; if (has[h]) { nx += dir[3 * h] - ea; ny += dir[3 * h + 1] - eb; nz += dir[3 * h + 2] - ed; } } }
        let n = mulMV(m, [nx, ny, nz]); const dn = n[0] * W[0] + n[1] * W[1] + n[2] * W[2]; n = norm([n[0] - dn * W[0], n[1] - dn * W[1], n[2] - dn * W[2]]);
        const covered = q; if (!q) { // look across the boundary; a fast ridge can have opened several bare cells in one step
          for (let far = 1.6; !q && far < reach + 1; far += 1.2) { const s = far * size, X = W[0] - n[0] * s, Y = W[1] - n[1] * s, Z = W[2] - n[2] * s, k = plates[owner[grid.index(X, Y, Z)]]; if (!k?.alive || k === p) continue; const i = this.cellAt(k, X, Y, Z); if (k.has[i]) { q = k; e = i; } }
          if (!q) continue; }
        this.plateVel(p, W[0] * R, W[1] * R, W[2] * R, va); this.plateVel(q, W[0] * R, W[1] * R, W[2] * R, vb);
        const conv = (vb[0] - va[0]) * n[0] + (vb[1] - va[1]) * n[1] + (vb[2] - va[2]) * n[2], pc = p.thick[c] > CONT, qc = q.thick[e] > CONT;
        // buoyant continents win; between two ocean plates the older (colder, denser) one starts to sink and then keeps sinking
        let loses; if (pc !== qc) loses = !pc; else { const key = p.id < q.id ? p.id * 32 + q.id : q.id * 32 + p.id, rec = this.polarity[key] ||= { t: -1e9 };
          if (now - rec.t > 15) rec.loser = pc ? (p.count < q.count ? p.id : q.id) : (p.birth[c] < q.birth[e] ? p.id : q.id); if (covered && conv > 5) rec.t = now; loses = rec.loser === p.id; }
        const both = pc && qc, kind = conv > 5 ? (both ? 'collide' : 'subduct') : 'other';
        if (isEdge) this.contacts.push({ p: p.id, q: q.id, x: [W[0], W[1], W[2]], n, len: size * R, kind, conv, loses, ridge: conv < -2 && !pc && now - p.birth[c] < 12 });
        if (loses && conv > 5 && !both) p.flex[c] = Math.min(4, p.flex[c] + 5 * dt);  // trench
        if (covered && loses && conv > 2) kill.push([c, q, e, both, W[0], W[1], W[2], n]);
      }
      for (const [c, q, e, both, x, y, z, n] of kill) {
        p.has[c] = 0; p.count--; const area = grid.area[c] * R * R; removed.push({ p: p.id, c, q: q.id, both, n });
        const back = both ? 0 : this.pastTrench(q, x, y, z, n), inland = km => { const s = Math.max(0, km - back) / R; return this.cellAt(q, x - n[0] * s, y - n[1] * s, z - n[2] * s); }; // toward the overriding plate
        if (both) {                                                             // collision: crust piles up into mountains
          let left = p.thick[c] * grid.area[c]; for (let k = 0; k < 12 && left > 0; k++) { const f = inland(k < 8 ? 30 + 500 * rng() * rng() : 0); if (q.has[f] && q.thick[f] < 68) { const g = Math.min(left / grid.area[f], 9); q.thick[f] += g; left -= g * grid.area[f]; } }
        } else {
          subArea += area; const age = Math.min(100, Math.max(0, now - p.birth[c]));
          const mass = area * 1e6 * RHO_ALPHA_DT * 2 * Math.sqrt(KAPPA * age / Math.PI) * 1000, g = this.slabEntry(x, y, z, n, back, 30), s = size * .35 * R;
          this.addCrust(p, c, q.id, this.slabEntry(x, y, z, n, back, 3), this.elevation(p, c));
          if (mass > 0) this.addTracer(g[0] + (rng() - .5) * s, g[1] + (rng() - .5) * s, g[2] + (rng() - .5) * s, mass, p.id, q.id);
          for (let k = 0; k < 2; k++) { const f = inland(170 + 160 * rng()); if (q.has[f] && q.thick[f] < 62) q.thick[f] += .22 * area / (grid.area[f] * R * R); } // volcanic arc
        }
      }
    }
    // gaps
    const all = this.stepNo % 4 === 0; if (this.pool) this.pool.owners(all); else this.ownerRange(0, cells, all); let todo = []; for (let c = 0; c < cells; c++) if (owner[c] < 0) todo.push(c);
    const ridge = todo.length;
    for (let pass = 0; todo.length && pass < 60; pass++) {
      const set = []; for (const c of todo) { const t = {}; let b = -1, bn = 0; for (let o = 0; o < 8; o++) { const w = owner[nb[8 * c + o]]; if (w < 0) continue; t[w] = (t[w] || 0) + (o & 1 ? 1 : 1.5) + rng() * .4; if (t[w] > bn) { bn = t[w]; b = w; } } set.push(b); }
      todo = todo.filter((c, i) => {
        if (set[i] < 0) return true; const p = plates[owner[c] = set[i]], k = this.cellAt(p, dir[3 * c], dir[3 * c + 1], dir[3 * c + 2]); if (p.has[k]) return false;
        // Two rasters never line up exactly. If the new cell would mostly lie on another plate this is a seam, not a ridge.
        const w = mulMV(p.R, [dir[3 * k], dir[3 * k + 1], dir[3 * k + 2]]); for (const q of plates) if (q.alive && q !== p && q.has[this.cellAt(q, w[0], w[1], w[2])]) return false;
        let s = 0, B = 0, T = 0; for (let o = 0; o < 8; o++) { const h = nb[8 * k + o]; if (p.has[h]) { s++; B += p.birth[h]; T += p.thick[h]; } }
        const hole = s >= 7; p.has[k] = 1; p.count++; p.birth[k] = hole ? B / s : now; p.thick[k] = hole ? T / s : OCEAN_CRUST; p.flex[k] = 0; return false;
      });
    }
    this.craftResolve(removed); if (dt) this.stats.subducted = subArea / dt; this.stats.ridge = ridge;
  }
  /** Weather one plate: mountains wear down and the rock settles along its shores, where it can grow into new land. Then list its cells within `reach` of its edge: [edge count, total, cells..., nearest edge cell of each...]. */
  scanPlate(p, reach, dt) {
    const { cells, nb } = this.grid, { has, thick, flex } = p, out = this.bands[p.id], seen = this.seen ||= new Uint32Array(cells), id = this.stamp = (this.stamp || 0) + 1, S = 2 + MAX_BAND; let n = 0;
    const { area } = this.grid, coast = this.coast ||= new Int32Array(cells); let mud = 0, nc = 0, room = 0;
    for (let c = 0, o = 0; c < cells; c++, o += 8) if (has[c]) {
      if (thick[c] > 38) { const g = (thick[c] - 38) * dt / 110; thick[c] -= g; mud += g * area[c]; } else if (thick[c] < SHELF) for (let k = 0; k < 8; k++) if (has[nb[o + k]] && thick[nb[o + k]] > CONT + 4) { coast[nc++] = c; room += area[c]; break; }
      if (flex[c] > 0) flex[c] = Math.max(0, flex[c] - dt * 1.2); // erosion, trench rebound
      if (!(has[nb[o]] && has[nb[o + 1]] && has[nb[o + 2]] && has[nb[o + 3]] && has[nb[o + 4]] && has[nb[o + 5]] && has[nb[o + 6]] && has[nb[o + 7]]) && n < MAX_BAND) { out[S + n] = c; out[2 + n++] = c; seen[c] = id; }
    }
    if (nc) { const g = mud / room; for (let i = 0; i < nc; i++) thick[coast[i]] += g; }
    out[0] = n; let from = 0; for (let ring = 0; ring < reach; ring++) { const to = n; for (let i = from; i < to; i++) for (let k = 8 * out[2 + i], e = k + 8; k < e; k++) { const c = nb[k]; if (has[c] && seen[c] !== id && n < MAX_BAND) { seen[c] = id; out[S + n] = out[S + i]; out[2 + n++] = c; } } from = to; }
    // Keep interior cells only where another plate already covers them. Later removals can only uncover more, so nothing is missed.
    const { dir } = this.grid, m = p.R, near = this.nearMap; let keep = out[0];
    for (let i = keep; i < n; i++) {
      const c = out[2 + i], a = dir[3 * c], b = dir[3 * c + 1], d = dir[3 * c + 2], x = m[0] * a + m[1] * b + m[2] * d, y = m[3] * a + m[4] * b + m[5] * d, z = m[6] * a + m[7] * b + m[8] * d;
      const mask = near[this.grid.index(x, y, z)] & ~(1 << p.id); if (mask) for (const k of this.plates) if (mask >> k.id & 1 && k.alive && k.has[this.cellAt(k, x, y, z)]) { out[S + keep] = out[S + i]; out[2 + keep++] = c; break; }
    }
    out[1] = keep;
  }
  /** Refresh which plate covers cells c0..c1; -1 marks bare mantle. */
  ownerRange(c0, c1, all) {
    const { owner, plates, nearMap: near } = this, { dir } = this.grid;
    for (let c = c0; c < c1; c++) {
      if (!all && (near[c] & near[c] - 1) === 0) continue; // deep inside one plate
      const x = dir[3 * c], y = dir[3 * c + 1], z = dir[3 * c + 2], o = plates[owner[c]]; if (o?.alive && o.has[this.cellAt(o, x, y, z)]) continue;
      let f = -1; for (const p of plates) if (p.alive && p.has[this.cellAt(p, x, y, z)]) { f = p.id; break; } owner[c] = f;
    }
  }
  /** For every cell, a bit mask of the plates whose ground lies within `reach` cells or so (coarse 8-cell blocks). */
  nearby(reach) {
    const { grid, owner } = this, n = grid.n, B = n >> 3; if (n & 7) return this.nearMap.fill(-1);
    let a = new Int32Array(6 * B * B); for (let f = 0, c = 0; f < 6; f++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++, c++) a[(f * B + (j >> 3)) * B + (i >> 3)] |= 1 << Math.max(0, owner[c]);
    const g = this.blocks ||= new CubeGrid(B); for (let k = Math.ceil((reach + 2) / 6); k > 0; k--) { const b = a.slice(); for (let c = 0; c < g.cells; c++) for (let o = 0; o < 8; o++) b[c] |= a[g.nb[8 * c + o]]; a = b; }
    const out = this.nearMap; for (let f = 0, c = 0; f < 6; f++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++, c++) out[c] = a[(f * B + (j >> 3)) * B + (i >> 3)]; return out;
  }
  /** How far (km) a point already lies beneath plate q, measured back to q's edge along n. */
  pastTrench(q, x, y, z, n) { const h = this.grid.size; let k = 1; while (k < 16 && q.has[this.cellAt(q, x + n[0] * h * k, y + n[1] * h * k, z + n[2] * h * k)]) k++; return (k - .5) * h * R; }
  /** Where rock found `back` km past the trench really is: that far down the bending slab, not flat under the plate. */
  slabEntry(x, y, z, n, back, depth) {
    let s = 0, d = depth; const h = back / 12; for (let i = 0; i < 12; i++) { const a = slabDip(d); s += h * Math.cos(a); d += h * Math.sin(a); }
    const o = (back - s) / R, u = norm([x + n[0] * o, y + n[1] * o, z + n[2] * o]); return u.map(v => v * (R - d));
  }
  /** Hot rock ponding under a plate leaks magma: a fixed plume draws an island chain across a moving plate. */
  hotspots(dt) {
    const t = this.tr; for (let i = 0; i < this.nt; i++) if (t.m[i] < -1.5e16 && this.rng() < .02 * dt) { const x = t.x[i], y = t.y[i], z = t.z[i], r = Math.hypot(x, y, z); if (r < R_TOP - 60) continue; const p = plates_(this, x / r, y / r, z / r); if (p) { const c = this.cellAt(p, x / r, y / r, z / r); if (p.has[c] && p.thick[c] < 18) p.thick[c] += 2; } }
  }
  reorganize() {
    if (this.stepNo % 3 === 0) this.enclaves(); const { grid, plates } = this, alive = plates.filter(p => p.alive); let big = null;
    for (const p of alive) { p.area = p.count / grid.cells; if (!big || p.area > big.area) big = p; }
    for (const p of alive) if (p.area < 0.003) {                                 // slivers weld onto their neighbour
      const votes = {}; for (const c of this.contacts) if (c.p === p.id) votes[c.q] = (votes[c.q] || 0) + 1; let to = plates[Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0]];
      if (!to?.alive && p.count) to = this.beside(p);
      if (to?.alive) this.weld(p, to); else if (p.count === 0) p.alive = false;
    }
    const n = plates.filter(p => p.alive).length;
    if (this.time - this.lastRift > (n < 9 ? 6 : 25) && n < MAX_PLATES - 1 && (big.area > 0.24 || n < 9)) { this.rift(big); this.lastRift = this.time; }
  }
  /** A small patch, be it a whole plate or a piece cut off from one, that a single other plate surrounds becomes part of that plate. Left alone, crumbs shed at moving boundaries drift through their host for ages. */
  enclaves() {
    const { grid, plates, owner } = this, { cells, nb, dir } = grid, seen = this.patch ||= new Int32Array(cells), list = this.patchList ||= new Int32Array(cells), max = ENCLAVE * cells; let id = 0;
    const at = (p, c) => mulMV(p.R, [dir[3 * c], dir[3 * c + 1], dir[3 * c + 2]]);
    for (const p of plates) if (p.alive) { const { has } = p, found = []; seen.fill(0);
      for (let c = 0; c < cells; c++) if (has[c] && !seen[c]) { let n = 1; list[0] = c; seen[c] = ++id; // walk the whole patch
        for (let i = 0; i < n; i++) for (let k = 8 * list[i], e = k + 8; k < e; k++) { const h = nb[k]; if (has[h] && !seen[h]) { seen[h] = id; list[n++] = h; } }
        if (n > max) continue; let to = -1;
        for (let i = 0; i < n && to > -2; i++) for (let k = 8 * list[i], e = k + 8; k < e; k++) if (!has[nb[k]]) { const o = owner[grid.index(...at(p, nb[k]))]; if (o < 0 || o === p.id) continue; if (to < 0) to = o; else if (o !== to) { to = -2; break; } }
        const q = plates[to]; if (q?.alive) found.push({ id, n, q, cut: list.slice(0, n) }); } // resolve() has just taken whatever was going down a trench, so all that is left here is stuck
      for (const { id, n, q, cut } of found) if (q.alive) { if (n === p.count) { this.weld(p, q); break; } this.graft(p, q, seen, id, cut); }
    }
  }
  /** Hand the cells of p marked `id` over to plate q. */
  graft(p, q, mark, id, cells) {
    const { grid, owner } = this, { nb, dir } = grid, dirOf = (o, c) => mulMV(o.R, [dir[3 * c], dir[3 * c + 1], dir[3 * c + 2]]);
    for (const m of cells) { const w = dirOf(p, m), g = grid.index(...w), h = this.cellAt(q, ...w); for (let k = -1; k < 8; k++) { // the two grids lie askew, so look one cell around as well
      const a = k < 0 ? g : nb[8 * g + k], c = k < 0 ? h : nb[8 * h + k]; if (owner[a] === p.id && mark[this.cellAt(p, dir[3 * a], dir[3 * a + 1], dir[3 * a + 2])] === id) owner[a] = q.id;
      if (!q.has[c]) { const f = this.cellAt(p, ...dirOf(q, c)); if (mark[f] === id) { q.has[c] = 1; q.count++; q.birth[c] = p.birth[f]; q.thick[c] = p.thick[f]; q.flex[c] = 0; } } } }
    const s = this.craft; if (s?.plate === p.id && mark[grid.index(...s.m)] === id) { s.m = mulTV(q.R, mulMV(p.R, s.m)); s.plate = q.id; }
    for (const c of cells) { p.has[c] = 0; p.count--; }
  }
  /** Some plate that lies next to p or over it, found cell by cell. */
  beside(p) { const { grid } = this, d = grid.dir; for (let c = 0; c < grid.cells; c++) if (p.has[c]) { const g = grid.index(...mulMV(p.R, [d[3 * c], d[3 * c + 1], d[3 * c + 2]])); for (let k = -1; k < 8; k++) { const q = this.plates[this.owner[k < 0 ? g : grid.nb[8 * g + k]]]; if (q?.alive && q !== p) return q; } } return null; }
  weld(p, to) {
    const { grid } = this; for (let c = 0; c < grid.cells; c++) if (!to.has[c]) { const w = mulMV(to.R, [grid.dir[3 * c], grid.dir[3 * c + 1], grid.dir[3 * c + 2]]), k = this.cellAt(p, ...w); if (p.has[k]) { to.has[c] = 1; to.count++; to.birth[c] = p.birth[k]; to.thick[c] = p.thick[k]; to.flex[c] = 0; } }
    if (this.craft?.plate === p.id) { this.craft.m = mulTV(to.R, mulMV(p.R, this.craft.m)); this.craft.plate = to.id; }
    p.alive = false; p.has.fill(0); p.count = 0; const k = this.cr; for (let i = 0; i < this.nc; i++) { if (k.sub[i] === p.id) k.sub[i] = -1; if (k.over[i] === p.id) k.over[i] = to.id; } for (let i = 0; i < this.nt; i++) { if (this.tr.sub[i] === p.id) this.tr.sub[i] = -1; if (this.tr.over[i] === p.id) this.tr.over[i] = to.id; }
    this.forget(p.id); this.log(`${p.name} plate welded onto ${to.name}`);
  }
  rift(p) {
    const { grid, rng } = this, q = this.newPlate(); if (!q) return; let g = [0, 0, 0], a = [0, 0, 0]; const d = grid.dir;
    for (let c = 0; c < grid.cells; c++) if (p.has[c]) { const w = p.thick[c] > CONT ? 3 : 1; for (let e = 0; e < 3; e++) g[e] += w * d[3 * c + e]; } g = norm(g);
    for (let c = 0; c < grid.cells; c += 7) if (p.has[c]) { const x = [d[3 * c], d[3 * c + 1], d[3 * c + 2]]; if (a[0] === 0 || x[0] * g[0] + x[1] * g[1] + x[2] * g[2] < a[0] * g[0] + a[1] * g[1] + a[2] * g[2]) a = x; } // cut across the long axis
    const k = a[0] * g[0] + a[1] * g[1] + a[2] * g[2], n = norm([a[0] - k * g[0] + .3 * (rng() - .5), a[1] - k * g[1] + .3 * (rng() - .5), a[2] - k * g[2] + .3 * (rng() - .5)]), h = n[0] * g[0] + n[1] * g[1] + n[2] * g[2], S = Math.floor(rng() * 1e6);
    q.R = p.R.slice(); this.forget(q.id); const far = c => { const x = d[3 * c], y = d[3 * c + 1], z = d[3 * c + 2]; return n[0] * x + n[1] * y + n[2] * z - h + .22 * fbm(x * 3, y * 3, z * 3, S) > 0; };
    for (let c = 0; c < grid.cells; c++) if (p.has[c]) { if (far(c)) { p.has[c] = 0; p.count--; q.has[c] = 1; q.count++; q.birth[c] = p.birth[c]; q.thick[c] = p.thick[c]; q.flex[c] = p.flex[c]; } }
    const ax = mulMV(p.R, cross(g, n)), s = 12 / R; q.w = p.w.map((v, e) => v + ax[e] * s); p.w = p.w.map((v, e) => v - ax[e] * s);
    for (let c = 0; c < grid.cells; c++) if (this.owner[c] === p.id && q.has[this.cellAt(q, d[3 * c], d[3 * c + 1], d[3 * c + 2])]) this.owner[c] = q.id;
    for (let i = 0; i < this.nt; i++) if (this.tr.sub[i] === p.id || this.tr.over[i] === p.id) { // slabs stay with the half they hang from
      const t = this.tr, r = Math.hypot(t.x[i], t.y[i], t.z[i]), u = mulTV(p.R, [t.x[i] / r, t.y[i] / r, t.z[i] / r]); if (n[0] * u[0] + n[1] * u[1] + n[2] * u[2] - h > 0) { if (t.sub[i] === p.id) t.sub[i] = q.id; if (t.over[i] === p.id) t.over[i] = q.id; } }
    { const k = this.cr; for (let i = 0; i < this.nc; i++) { // sunken sea floor stays joined to the half it broke off with
      if (k.uid[i] === p.uid && far(k.cell[i])) { k.uid[i] = q.uid; if (k.sub[i] === p.id) k.sub[i] = q.id; }
      if (k.over[i] === p.id) { const r = Math.hypot(k.x[i], k.y[i], k.z[i]); if (q.has[this.cellAt(q, k.x[i] / r, k.y[i] / r, k.z[i] / r)]) k.over[i] = q.id; } } }
    if (this.craft?.plate === p.id && this.craft.mode === 'anchored' && q.has[grid.index(...this.craft.m)]) this.craft.plate = q.id;
    this.log(`${p.name} plate rifted: ${q.name} breaks away`);
  }
  forget(id) { for (const k in this.polarity) if ((k >> 5) === id || (k & 31) === id) delete this.polarity[k]; }
  log(text) { this.events.push({ t: this.time, text }); }

  // ---------------------------------------------------------------- craft
  /** Anchor to the rock at material direction m of a plate, `depth` km below its surface. */
  anchorCraft(plate, m, depth = 0) {
    this.craft = { mode: 'anchored', plate, m: norm(m), depth, pos: null, sub: -1, over: -1, T: null, sinceMyr: this.time };
    const p = this.plates[plate]; if (!p?.alive) { this.craft = null; return false; }
    const c = this.grid.index(...this.craft.m); if (!p.has[c]) { const w = mulMV(p.R, this.craft.m), q = this.plates[this.owner[this.grid.index(...w)]]; this.enterSlab(p.id, q.id, w); } // plate was consumed while the order was in flight
    this.updateCraft(0); return true;
  }
  enterSlab(sub, over, w, n) { const c = this.craft, d = Math.max(1, c.depth), pos = n ? this.slabEntry(...w, n, this.pastTrench(this.plates[over], ...w, n), d) : w.map(v => v * (R - d)); Object.assign(c, { mode: 'subducting', sub, over, pos }); this.log(`Craft crossed the trench: ${this.plates[sub].name} dives under ${this.plates[over].name}`); }
  craftResolve(removed) {
    const c = this.craft; if (!c || c.mode !== 'anchored') return; const k = this.grid.index(...c.m), e = removed.find(v => v.p === c.plate && v.c === k); if (!e) return;
    const p = this.plates[e.p], w = mulMV(p.R, c.m); if (!e.both) this.enterSlab(e.p, e.q, w, e.n);
    else { const q = this.plates[e.q]; c.plate = q.id; c.m = mulTV(q.R, w); c.depth += 15; this.log(`Continents collided: craft buried in the suture with ${q.name}`); }
  }
  /** How fast ballast alone moves the craft through the rock, km/Myr, positive down. Its hot hull softens a film of rock around it, so weight lets it creep. */
  sinkSpeed(x, y, z, w, soft) { const d = R - Math.sqrt(x * x + y * y + z * z); return this.ballast * (1 - w) * ((d < 660 ? 11 : 11 - 7.5 * smooth(660, 900, d)) + 70 * soft); }
  /** Like an underwater glider, it trades part of its sinking or rising for motion along `heading` (radians, clockwise from north). */
  /** Carry a loose craft for dt along exactly the velocity field that moves the rock around it, plus its own creep. */
  drift(c, dt) {
    const n = Math.ceil(dt / .05) || 1, v = [0, 0, 0], u = [0, 0, 0], h = dt / n; let [x, y, z] = c.pos;
    const vel = (x, y, z, o) => { const w = this.slabVel(x, y, z, c.sub, c.over, o); if (this.ballast) { const r = Math.sqrt(x * x + y * y + z * z), s = this.sinkSpeed(x, y, z, w, softness(this.doors, x, y, z)) / r; o[0] -= x * s; o[1] -= y * s; o[2] -= z * s; const q = Math.sqrt(x * x + y * y) || 1, g = Math.abs(this.ballast) * (1 - w) * GLIDE, E = Math.sin(this.heading) * g, N = Math.cos(this.heading) * g; o[0] += -y / q * E - x * z / (q * r) * N; o[1] += x / q * E - y * z / (q * r) * N; o[2] += q / r * N; } return w; };
    for (let i = 0; i < n; i++) { // midpoint rule
      vel(x, y, z, v); const w = vel(x + v[0] * h / 2, y + v[1] * h / 2, z + v[2] * h / 2, u); x += u[0] * h; y += u[1] * h; z += u[2] * h;
      const r = Math.hypot(x, y, z); if (r < R_CMB + 5) { if (this.ballast > 0 && softness(this.doors, x, y, z) > .3) { if (r < R_CMB - 4) { c.mode = 'core'; break; } } else { const k = (R_CMB + 5) / r; x *= k; y *= k; z *= k; } } if (w > 0 && w < .02) c.sub = -1;
      if (r > R - 1) { const k = (R - 1) / r; x *= k; y *= k; z *= k; }
    }
    c.pos = [x, y, z]; if (c.mode !== 'core') { c.guide = vel(x, y, z, v); if (Math.hypot(x, y, z) < R_CMB + 5.5 && this.ballast >= 0) { const r2 = x * x + y * y + z * z, k = (v[0] * x + v[1] * y + v[2] * z) / r2; if (k < 0) { v[0] -= k * x; v[1] -= k * y; v[2] -= k * z; } } c.vel = v; }
  }
  /** Where the craft would go if the flow and its ballast stayed as they are. */
  forecast(span = 90) {
    const c = this.craft; if (!c || (c.mode !== 'mantle' && c.mode !== 'subducting')) return null; const g = { mode: c.mode, pos: c.pos.slice(), sub: c.sub, over: c.over, vel: c.vel }, out = [...g.pos];
    for (let t = 0; t < span && g.mode !== 'core' && Math.hypot(...g.pos) < R_TOP - 35; t += 1.5) { this.drift(g, 1.5); out.push(...g.pos); if (Math.hypot(...g.pos) > R_TOP) break; } return Float32Array.from(out);
  }
  updateCraft(dt) {
    const c = this.craft; if (!c || c.mode === 'core') return;
    if (c.mode === 'anchored' && c.depth > 60 && this.ballast > .5) { const p = this.plates[c.plate]; c.mode = 'mantle'; c.pos = mulMV(p.R, c.m).map(v => v * Math.min(R_TOP - 60, R - c.depth)); c.sub = c.over = -1; this.log(`Heavy enough to drop out of the base of ${p.name}`); }
    if (c.mode === 'anchored') { const p = this.plates[c.plate], w = mulMV(p.R, c.m); c.pos = w.map(v => v * (R - c.depth)); c.vel = this.plateVel(p, ...c.pos, [0, 0, 0]); c.guide = 1; }
    else {
      this.drift(c, dt); const [x, y, z] = c.pos, r = Math.hypot(x, y, z); if (c.mode === 'core') { this.log('Through the door: the craft falls into the liquid core'); return; }
      if (c.mode === 'subducting' && c.guide === 0) { c.mode = 'mantle'; this.log(`Slab let go: craft now drifts in the mantle convection cell at ${Math.round(R - r)} km`); }
      if (c.mode === 'mantle' && r >= R_TOP - 35) /* vertical flow dies out at the lid; plates grow by freezing the rock just beneath */ { const w = [x / r, y / r, z / r], p = this.plates[this.owner[this.grid.index(...w)]]; c.mode = 'anchored'; c.plate = p.id; c.m = mulTV(p.R, w); c.depth = R - r; this.log(`Craft rose with the upwelling and froze into the base of ${p.name}`); }
    }
    const r = Math.hypot(...c.pos), d = R - r, amb = geotherm(r); if (c.T === null) c.T = d < 1 ? 285 : amb;
    c.T += (amb - c.T) * (1 - Math.exp(-dt / (c.mode === 'subducting' ? 6 : c.mode === 'mantle' ? 40 : 1)));   // rock around the craft warms by conduction
  }
  craftReport() {
    const c = this.craft; if (!c) return null; const r = Math.hypot(...c.pos), d = R - r;
    const f = this.flowAt(...c.pos, [0, 0, 0]); return { flow: f, amb: geotherm(r), mode: c.mode, plate: c.plate, m: c.m, pos: c.pos, vel: c.vel, depth: d, T: c.T, P: pressure(r), sub: c.sub, over: c.over, guide: c.guide, layer: layerName(d), rho: d < 7 ? 2900 : premDensity(r) * (1 + 3e-5 * expansivity(r) * (d < 100 ? 0 : geotherm(r) - c.T)) };
  }

  // ---------------------------------------------------------------- step
  /** Work out how everything moves from now; afterwards the state is valid for [time, time + dt]. */
  prepare() { this.solveFlow(); this.ready = true; }
  /** Advance by dt. Returns tracer positions before and after for smooth playback. */
  step(record = false) {
    if (!this.ready) this.prepare(); const dt = this.dt, n = this.nt, t = this.tr; let seg = null, mk = null;
    if (record) { seg = new Float32Array(n * 8); mk = new Float32Array(MARKERS * 6); for (let i = 0, o = 0; i < n; i++, o += 8) { seg[o] = t.x[i]; seg[o + 1] = t.y[i]; seg[o + 2] = t.z[i]; seg[o + 3] = t.m[i]; } for (let i = 0; i < MARKERS; i++) for (let e = 0; e < 3; e++) mk[6 * i + e] = this.mk[3 * i + e]; }
    const nc = this.nc; this.advect(dt); let crust1 = null; if (record) { const k = this.cr; crust1 = new Float32Array(3 * nc); for (let i = 0; i < nc; i++) { crust1[3 * i] = k.x[i]; crust1[3 * i + 1] = k.y[i]; crust1[3 * i + 2] = k.z[i]; } for (let i = 0, o = 4; i < n; i++, o += 8) { seg[o] = t.x[i]; seg[o + 1] = t.y[i]; seg[o + 2] = t.z[i]; seg[o + 3] = t.m[i]; } for (let i = 0; i < MARKERS; i++) for (let e = 0; e < 3; e++) mk[6 * i + 3 + e] = this.mk[3 * i + e]; }
    for (const p of this.plates) if (p.alive) p.R = orthonormalize(matMul(rotMat(p.w[0] * dt, p.w[1] * dt, p.w[2] * dt), p.R));
    this.updateCraft(dt); this.time += dt; this.stepNo++; this.resolve(dt); this.hotspots(dt); this.cull(); this.reorganize(); this.ready = false;
    return { seg, mk, crust1 };
  }

  // ---------------------------------------------------------------- output
  elevation(p, c) { // km, from isostasy (crust) and cooling (sea floor)
    const t = p.thick[c], age = Math.max(0, this.time - p.birth[c]), k = smooth(16, 27, t);
    const cont = .55 + (t - CONT_CRUST) * .15, oc = -2.6 - .35 * Math.sqrt(Math.min(age, 70)) - .4 * smooth(70, 160, age) + (t - OCEAN_CRUST) * .22; return oc + (cont - oc) * k - p.flex[c];
  }
  /** Plate raster as RGBA half floats (coverage, age, elevation, crust thickness), 6 faces with a 1-texel gutter. */
  plateTexture(p, out) {
    const { grid } = this, n = grid.n, w = n + 2, { nb } = grid, A = this.tA ||= new Float32Array(4 * grid.cells); A.fill(0); const rim = []; if (out) out.fill(0); else out = new Float16Array(6 * w * w * 4);
    for (let c = 0; c < grid.cells; c++) if (p.has[c]) { const o = 4 * c; A[o] = 1; A[o + 1] = Math.min(400, Math.max(0, this.time - p.birth[c])); A[o + 2] = this.elevation(p, c); A[o + 3] = p.thick[c]; for (let k = 0; k < 8; k++) if (!p.has[nb[8 * c + k]]) rim.push(nb[8 * c + k]); }
    for (const c of new Set(rim)) { let s = 0, a = 0, b = 0, d = 0; for (let k = 0; k < 8; k++) { const g = nb[8 * c + k], o = 4 * g; if (p.has[g]) { s++; a += A[o + 1]; b += A[o + 2]; d += A[o + 3]; } } A[4 * c + 1] = a / s; A[4 * c + 2] = b / s; A[4 * c + 3] = d / s; }
    if (!this.gut) { this.gut = new Int32Array(6 * w * w); for (let f = 0, k = 0; f < 6; f++) for (let j = -1; j <= n; j++) for (let i = -1; i <= n; i++, k++) this.gut[k] = i >= 0 && j >= 0 && i < n && j < n ? (f * n + j) * n + i : grid.index(...grid.at(f, i, j)); }
    for (let k = 0; k < this.gut.length; k++) { const g = 4 * this.gut[k], o = 4 * k; if (A[g + 3]) { out[o] = A[g]; out[o + 1] = A[g + 1]; out[o + 2] = A[g + 2]; out[o + 3] = A[g + 3]; } }
    return out;
  }
  /** Places on a sinking plate that will reach a trench soon: good spots to drop a craft. */
  trenchSites() {
    const o = [], g = [0, 0, 0]; for (const c of this.contacts) if (c.loses && c.kind === 'subduct' && c.conv > 25 && this.rng() < .05) { const s = 160 / R, x = norm(c.x.map((v, e) => v + c.n[e] * s)), p = this.plates[c.p]; if (!p.alive) continue; const k = this.cellAt(p, ...x); if (!p.has[k] || p.thick[k] > CONT) continue; this.plateVel(p, x[0] * R, x[1] * R, x[2] * R, g); o.push({ plate: c.p, over: c.q, m: mulTV(p.R, x), conv: c.conv }); }
    return o.sort((a, b) => b.conv - a.conv).slice(0, 24);
  }
  summary() {
    let s = 0, w = 0, mx = 0, cont = 0; const v = [0, 0, 0], { grid } = this;
    for (let c = 0; c < grid.cells; c += 5) { const p = this.plates[this.owner[c]]; if (!p) continue; const d = grid.dir; this.plateVel(p, d[3 * c] * R, d[3 * c + 1] * R, d[3 * c + 2] * R, v); const q = Math.hypot(...v), a = grid.area[c]; s += q * a; w += a; mx = Math.max(mx, q); if (p.thick[this.cellAt(p, d[3 * c], d[3 * c + 1], d[3 * c + 2])] > CONT) cont += a; }
    return { meanSpeed: s / w / 10, maxSpeed: mx / 10, mantleRms: this.stats.mantleRms, continents: cont / w, subduction: (this.stats.subducted || 0) / 1e6, tracers: this.nt, plates: this.plates.filter(p => p.alive).length };
  }

  // ---------------------------------------------------------------- save / load
  serialize() {
    const parts = [], put = a => parts.push(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)), n = this.nt, al = this.plates.filter(p => p.alive);
    const head = { v: 2, nc: this.nc, nextUid: this.nextUid, seed: this.seed, n: this.grid.n, rng: this.rng.s, time: this.time, stepNo: this.stepNo, nt: n, nextName: this.nextName, lastRift: this.lastRift, polarity: this.polarity, plates: al.map(p => ({ id: p.id, uid: p.uid, name: p.name, R: p.R, w: p.w, cells: p.count })) };
    for (const p of al) { const idx = new Int32Array(p.count), q = [0, 1, 2].map(() => new Float32Array(p.count)); let i = 0; for (let c = 0; c < this.grid.cells; c++) if (p.has[c]) { idx[i] = c; q[0][i] = p.birth[c]; q[1][i] = p.thick[c]; q[2][i++] = p.flex[c]; } put(idx); q.forEach(put); }
    for (const k of ['x', 'y', 'z', 'm', 'age']) put(this.tr[k].subarray(0, n)); put(this.mk.subarray(0, 3 * SEEDED)); put(this.mkLife.subarray(0, SEEDED)); put(this.owner); put(this.tr.sub.subarray(0, n)); put(this.tr.over.subarray(0, n));
    const pad4 = () => { const l = parts.reduce((s, p) => s + p.length, 0) % 4; if (l) parts.push(new Uint8Array(4 - l)); }; pad4(); for (const k of ['x', 'y', 'z', 'age', 'elev', 'uid', 'cell', 'sub', 'over']) put(this.cr[k].subarray(0, this.nc));
    let h = new TextEncoder().encode(JSON.stringify(head)); const pad = (4 - (h.length + 4) % 4) % 4, len = 4 + h.length + pad + parts.reduce((s, p) => s + p.length, 0), out = new Uint8Array(len);
    new DataView(out.buffer).setUint32(0, h.length, true); out.set(h, 4); let o = 4 + h.length + pad; for (const p of parts) { out.set(p, o); o += p.length; } return out;
  }
  static deserialize(buf, opts = {}) {
    const len = new DataView(buf).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))), e = new Engine({ seed: h.seed, n: h.n, ...opts }); let o = 4 + len; o += (4 - o % 4) % 4;
    const get = (T, n) => { const a = new T(buf.slice(o, o + n * T.BYTES_PER_ELEMENT)); o += n * T.BYTES_PER_ELEMENT; return a; };
    Object.assign(e, { time: h.time, stepNo: h.stepNo, nt: h.nt, lastRift: h.lastRift, polarity: h.polarity }); e.rng.s = h.rng;
    for (const q of h.plates) {
      const c = e.grid.cells, p = { id: q.id, uid: q.uid ?? e.nextUid++, alive: true, ...e.blank(), R: q.R, w: q.w, name: q.name, count: q.cells, area: q.cells / c };
      const idx = get(Int32Array, q.cells), b = get(Float32Array, q.cells), t = get(Float32Array, q.cells), f = get(Float32Array, q.cells); for (let i = 0; i < q.cells; i++) { p.has[idx[i]] = 1; p.birth[idx[i]] = b[i]; p.thick[idx[i]] = t[i]; p.flex[idx[i]] = f[i]; } e.plates[q.id] = p;
    }
    for (let i = 0; i < e.plates.length; i++) e.plates[i] ||= { id: i, alive: false, ...e.blank(), R: [1, 0, 0, 0, 1, 0, 0, 0, 1], w: [0, 0, 0], count: 0 };
    e.nextName = h.nextName; for (const k of ['x', 'y', 'z', 'm', 'age']) e.tr[k].set(get(Float32Array, h.nt)); e.mk.set(get(Float32Array, SEEDED * 3)); e.mkLife.set(get(Float32Array, SEEDED)); for (let i = SEEDED; i < MARKERS; i++) e.respawnMarker(i, true); e.owner.set(get(Int8Array, e.grid.cells)); e.tr.sub.set(get(Int8Array, h.nt)); e.tr.over.set(get(Int8Array, h.nt));
    if (h.v >= 2) { o += (4 - (o - (4 + len + (4 - (4 + len) % 4) % 4)) % 4) % 4; e.nc = h.nc; e.nextUid = h.nextUid; for (const k of ['x', 'y', 'z', 'age', 'elev']) e.cr[k].set(get(Float32Array, h.nc)); for (const k of ['uid', 'cell']) e.cr[k].set(get(Int32Array, h.nc)); for (const k of ['sub', 'over']) e.cr[k].set(get(Int8Array, h.nc)); }
    return e;
  }
}
const T1 = [0, 0, 0], T2 = [0, 0, 0], T3 = [0, 0, 0];
const plates_ = (e, x, y, z) => e.plates[e.owner[e.grid.index(x, y, z)]];
