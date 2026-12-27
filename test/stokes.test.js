import test from 'node:test'; import assert from 'node:assert/strict';
import { SphHarm } from '../src/engine/sphharm.js'; import { Stokes } from '../src/engine/stokes.js';
import { premDensity, pressure, R, R_CMB, R_TOP, G, MS_TO_KMMYR } from '../src/engine/earth.js'; import { CubeGrid } from '../src/engine/cubegrid.js';
const near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m ?? ''} ${a} vs ${b}`);

test('reference Earth has the right mass and pressures', () => {
  let m = 0; for (let r = .5; r < R; r++) m += 4 * Math.PI * r * r * 1e9 * premDensity(r);
  near(m / 5.972e24, 1, 0.005, 'mass'); near(pressure(R_CMB), 136, 3, 'CMB GPa'); near(pressure(0), 364, 6, 'centre GPa');
});
test('cube grid round-trips and covers the sphere', () => {
  const g = new CubeGrid(24); let a = 0;
  for (let c = 0; c < g.cells; c++) { a += g.area[c]; assert.equal(g.index(g.dir[3 * c], g.dir[3 * c + 1], g.dir[3 * c + 2]), c); }
  near(a / (4 * Math.PI), 1, 2e-3);
});
test('vector harmonic transform inverts itself', () => {
  const s = new SphHarm(12, 20, 32), n = s.nlm, z = () => new Float64Array(n), rc = z(), rs = z(), c = [z(), z(), z(), z()], g = () => new Float64Array(20 * 32);
  for (let q = 1; q < n; q++) { rc[q] = Math.sin(q); for (let i = 0; i < 4; i++) c[i][q] = Math.cos(q * (i + 1)); if (s.m[q]) rs[q] = Math.cos(q); else c[1][q] = c[3][q] = 0; }
  const vr = g(), vt = g(), vp = g(); s.synthesizeVec(rc, rs, ...c, vr, vt, vp, 0);
  const o = [z(), z(), z(), z()], a = z(), b = z(); s.analyzeVec(vt, vp, ...o); s.analyze(vr, 0, a, b);
  for (let q = 1; q < n; q++) { near(a[q], rc[q], 1e-10); near(b[q], rs[q], 1e-10); for (let i = 0; i < 4; i++) near(o[i][q], c[i][q], 1e-10); }
});
test('rigid rotation is purely toroidal degree 1 and carries the whole mantle', () => {
  const s = new Stokes(3, 17); for (let i = 0; i < 17; i++) near(s.St[17 + i], s.r[i] / R_TOP, 1e-6); near(s.Zt[1], 0, 1e-9 * s.Zt[2]);
});
test('Stokes solver matches the analytic uniform-viscosity solution', () => {
  // Homogeneous poloidal solutions have ur ~ r^(l-1), r^(l+1), r^(-l), r^(-l-2). Check surface-driven flow lies in that span.
  const nr = 65, l = 4, s = new Stokes(l, nr, () => 1e21), x = i => s.r[i] / R_TOP, p = [l - 1, l + 1, -l, -l - 2];
  const L = l * (l + 1), b = R_CMB / R_TOP, A = [], B = [0, 0, 0, 1];
  A.push(p.map(e => 1), p.map(e => b ** e), p.map(e => { // free slip at core: r d/dr(uh/r) + ur/r = 0
    const uh = (e + 2) / L; return (uh * (e - 1) + 1) * b ** (e - 1); }), p.map(e => (e + 2) / L));
  const M = A.flat(), n = 4; for (let c = 0; c < n; c++) for (let r = 0; r < n; r++) if (r !== c) { let pv = c; if (Math.abs(M[c * n + c]) < 1e-12) for (let q = c + 1; q < n; q++) if (Math.abs(M[q * n + c]) > 1e-12) { pv = q; for (let j = 0; j < n; j++) [M[c * n + j], M[pv * n + j]] = [M[pv * n + j], M[c * n + j]];[B[c], B[pv]] = [B[pv], B[c]]; break; } const f = M[r * n + c] / M[c * n + c]; for (let j = 0; j < n; j++) M[r * n + j] -= f * M[c * n + j]; B[r] -= f * B[c]; }
  const k = B.map((v, i) => v / M[i * n + i]);
  for (let i = 0; i < nr; i += 8) near(s.Sr[l * nr + i], k.reduce((t, c, j) => t + c * x(i) ** p[j], 0), 2e-3, 'ur');
});
test('a dense load sinks', () => { const s = new Stokes(4, 17); for (let l = 1; l <= 4; l++) assert.ok(s.Kr[l * 289 + 8 * 17 + 8] < 0); assert.ok(s.Zp[2] > 0 && s.Zt[2] > 0); });
