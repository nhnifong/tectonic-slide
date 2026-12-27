// Splits the heavy loops over CPU cores. The engine's arrays live in shared memory; helpers run the same Engine
// methods on fixed slices, so the result does not depend on timing. The engine thread takes a slice too.
import { Engine, MAX_PLATES } from './engine.js';
const GEN = 0, JOB = 1, LEFT = 2, NT = 3, REACH = 4, NC = 5, JOBS = { advect: 1, deposit: 2, layers: 3, basis: 4, scan: 5, textures: 6, owners: 7 };
const view = (T, n) => new T(new SharedArrayBuffer(n * T.BYTES_PER_ELEMENT));
const cut = (n, k, of) => [Math.floor(n * k / of), Math.floor(n * (k + 1) / of)];
export class Pool {
  static async create(e, threads) {
    const p = new Pool(); p.e = e; p.n = threads; p.ctl = view(Int32Array, 6); p.par = view(Float64Array, 1 + MAX_PLATES * 13); p.loads = Array.from({ length: threads }, () => view(Float32Array, e.load.length)); p.pulls = Array.from({ length: threads }, () => view(Float64Array, 3 * MAX_PLATES)); p.up = view(Float64Array, threads);
    e.bands = e.newBands(); for (let i = 0; i < MAX_PLATES; i++) e.plates[i] ||= { id: i, alive: false, count: 0, w: [0, 0, 0], R: [1, 0, 0, 0, 1, 0, 0, 0, 1], ...e.blank() };
    p.tex = Array.from({ length: MAX_PLATES }, () => view(Float16Array, 24 * (e.grid.n + 2) ** 2));
    const share = { grid: e.grid.n, bands: e.bands, owner: e.owner, near: e.nearMap, tex: p.tex, rasters: e.plates.map(q => ({ has: q.has, birth: q.birth, thick: q.thick, flex: q.flex })), ctl: p.ctl, par: p.par, up: p.up, n: threads, tr: e.tr, mk: e.mk, mkLife: e.mkLife, cr: { x: e.cr.x, y: e.cr.y, z: e.cr.z, age: e.cr.age, sub: e.cr.sub, over: e.cr.over }, vel: e.vel, lc: e.lc, ls: e.ls, surf: e.surf, chi: e.chi, bas: e.bas, lmax: e.sh.lmax };
    p.workers = Array.from({ length: threads - 1 }, () => new Worker(new URL('./helper.js', import.meta.url), { type: 'module' }));
    await Promise.all(p.workers.map((w, i) => new Promise((ok, no) => { w.onmessage = ok; w.onerror = () => no(new Error('helper failed')); w.postMessage({ ...share, k: i + 1, load: p.loads[i + 1], pull: p.pulls[i + 1] }); }))).catch(err => { p.close(); throw err; });
    return p;
  }
  close() { for (const w of this.workers) w.terminate(); }
  run(job, own) {
    const { ctl, par, e } = this; for (let i = 0; i < MAX_PLATES; i++) { const p = e.plates[i], o = 1 + 13 * i; par[o] = p?.alive ? 1 : 0; if (p) { par.set(p.w, o + 1); par.set(p.R, o + 4); } }
    ctl[NT] = e.nt; ctl[NC] = e.nc; ctl[JOB] = JOBS[job]; Atomics.store(ctl, LEFT, this.n - 1); Atomics.add(ctl, GEN, 1); Atomics.notify(ctl, GEN); own();
    for (let l; (l = Atomics.load(ctl, LEFT)) > 0;) if (Atomics.wait(ctl, LEFT, l, 10000) === 'timed-out') throw new Error('a physics thread stopped responding');
  }
  advect(dt) { this.par[0] = dt; this.run('advect', () => slice.advect(this.e, 0, this.n, dt)); }
  deposit(L, pull) { this.run('deposit', () => slice.deposit(this.e, 0, this.n, this.loads[0], this.pulls[0])); for (let t = 0; t < this.n; t++) { const a = this.loads[t], b = this.pulls[t]; for (let i = 0; i < L.length; i++) L[i] += a[i]; for (let i = 0; i < b.length; i++) pull[i] += b[i]; } }
  scan(reach, dt) { this.par[0] = dt; this.ctl[REACH] = reach; this.run('scan', () => slice.scan(this.e, 0, this.n, reach, dt)); }
  owners(all) { this.ctl[REACH] = all ? 1 : 0; this.run('owners', () => slice.owners(this.e, 0, this.n, all)); }
  /** Textures of all live plates, as copies that can be handed to the page. */
  textures(spare) { const { e } = this; this.par[0] = e.time; this.run('textures', () => slice.textures(e, 0, this.n, this.tex)); return e.plates.filter(p => p.alive).map(p => ({ id: p.id, data: copy(this.tex[p.id], spare) })); }
  basis(count) { this.run('basis', () => slice.basis(this.e, 0, this.n, count)); }
  layers() { this.run('layers', () => { this.up[0] = slice.layers(this.e, 0, this.n); }); return this.up.reduce((a, b) => a + b, 0); }
}
const copy = (t, spare) => { const b = spare?.pop(), o = b?.byteLength === t.byteLength ? new Float16Array(b) : new Float16Array(t.length); o.set(t); return o; }; // reuse returned memory
const live = e => e.plates.filter(p => p.alive);
const slice = {
  advect(e, k, n, dt) { e.advectRange(...cut(e.nt, k, n), dt); e.markerRange(...cut(e.mkLife.length, k, n), dt); e.crustRange(...cut(e.nc, k, n), dt); },
  deposit(e, k, n, L, pull) { L.fill(0); pull.fill(0); e.depositRange(...cut(e.nt, k, n), L, pull); },
  scan(e, k, n, reach, dt) { live(e).forEach((p, i) => { if (i % n === k) e.scanPlate(p, reach, dt); }); },
  owners(e, k, n, all) { e.ownerRange(...cut(e.grid.cells, k, n), all); },
  textures(e, k, n, tex) { live(e).forEach((p, i) => { if (i % n === k) e.plateTexture(p, tex[p.id]); }); },
  basis(e, k, n, count = e.plates.filter(p => p.alive).length) { e.basisRange(...cut(count, k, n)); },
  layers(e, k, n) { return e.layerRange(...cut(e.st.nr, k, n)); }
};
/** Body of a helper thread. */
export function help(d, ready) {
  const e = new Engine({ n: d.grid, lmax: d.lmax }), { ctl, par, k, n } = d; Object.assign(e, { tr: d.tr, mk: d.mk, mkLife: d.mkLife, cr: d.cr, vel: d.vel, lc: d.lc, ls: d.ls, surf: d.surf, chi: d.chi, bas: d.bas, bands: d.bands, owner: d.owner, nearMap: d.near });
  e.plates = Array.from({ length: MAX_PLATES }, (_, id) => ({ id, alive: false, w: [0, 0, 0], R: new Array(9), ...d.rasters[id] })); let seen = Atomics.load(ctl, GEN); ready();
  for (; ;) {
    Atomics.wait(ctl, GEN, seen); const g = Atomics.load(ctl, GEN); if (g === seen) continue; seen = g;
    for (let i = 0; i < MAX_PLATES; i++) { const p = e.plates[i], o = 1 + 13 * i; p.alive = par[o] === 1; for (let c = 0; c < 3; c++) p.w[c] = par[o + 1 + c]; for (let c = 0; c < 9; c++) p.R[c] = par[o + 4 + c]; } e.nt = ctl[NT]; e.nc = ctl[NC];
    if (ctl[JOB] === 1) slice.advect(e, k, n, par[0]); else if (ctl[JOB] === 2) slice.deposit(e, k, n, d.load, d.pull); else if (ctl[JOB] === 4) slice.basis(e, k, n); else if (ctl[JOB] === 5) slice.scan(e, k, n, ctl[REACH], par[0]); else if (ctl[JOB] === 6) { e.time = par[0]; slice.textures(e, k, n, d.tex); } else if (ctl[JOB] === 7) slice.owners(e, k, n, ctl[REACH] === 1); else d.up[k] = slice.layers(e, k, n);
    if (Atomics.sub(ctl, LEFT, 1) === 1) Atomics.notify(ctl, LEFT);
  }
}
