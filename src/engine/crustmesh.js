// Turns the tracked patches of sunken sea floor back into a surface. Patches remember which cell of their plate they
// were, so neighbours on the plate stay neighbours in the mantle, and the sheet stays joined to the part still outside.
import { R } from './earth.js'; import { rotMat, matMul, smooth } from './math.js';
export const STRIDE = 16; // pos0 3, pos1 3, normal 3, material direction 3, heat, elevation, fade, spare
const TEAR = 330, APRON = 7;  // km between neighbours before the sheet counts as torn; cells of outside plate shown
export function crustTopology(e) {
  const { grid, cr, nc } = e, { nb, dir, cells, n } = grid, byUid = new Map(e.plates.filter(p => p.alive).map(p => [p.uid, p]));
  const size = 1 << 19, keys = e.ck ||= new Float64Array(size), vals = e.cv ||= new Int32Array(size); keys.fill(-1);
  const slot = k => { let h = (Math.imul(k | 0, 0x9E3779B1) ^ Math.floor(k / 65536)) & size - 1; while (keys[h] !== -1 && keys[h] !== k) h = h + 1 & size - 1; return h; };
  const put = (u, c, v) => { const k = u * cells + c, h = slot(k); keys[h] = k; vals[h] = v; }, find = (u, c) => { const h = slot(u * cells + c); return keys[h] === -1 ? -1 : vals[h]; };
  const surf = []; for (let i = 0; i < nc; i++) { const p = byUid.get(cr.uid[i]); if (!p || !p.has[cr.cell[i]]) put(cr.uid[i], cr.cell[i], i); }
  // the last stretch of each plate before its trench
  let ring = []; const add = (p, c, k) => { if (p.has[c] && find(p.uid, c) < 0 && nc + surf.length < 170000) { put(p.uid, c, nc + surf.length); surf.push([p, c, k]); ring.push([p, c]); } };
  for (let i = 0; i < nc; i++) if (cr.age[i] < 6) { const p = byUid.get(cr.uid[i]); if (p) for (let o = 0; o < 8; o++) add(p, nb[8 * cr.cell[i] + o], 0); }
  for (let k = 1; k < APRON; k++) { const from = ring; ring = []; for (const [p, c] of from) for (let o = 0; o < 8; o++) add(p, nb[8 * c + o], k); }
  const nv = nc + surf.length, V = new Float32Array(nv * STRIDE), idx = [];
  for (let i = 0, o = 0; i < nc; i++, o += STRIDE) { const c = 3 * cr.cell[i]; V[o] = cr.x[i]; V[o + 1] = cr.y[i]; V[o + 2] = cr.z[i]; V[o + 9] = dir[c]; V[o + 10] = dir[c + 1]; V[o + 11] = dir[c + 2]; V[o + 12] = smooth(2, 55, cr.age[i]); V[o + 13] = cr.elev[i]; V[o + 14] = 1; }
  surf.forEach(([p, c, k], i) => { const o = (nc + i) * STRIDE, a = dir[3 * c], b = dir[3 * c + 1], d = dir[3 * c + 2], m = p.R, r = R - 3; V[o] = (m[0] * a + m[1] * b + m[2] * d) * r; V[o + 1] = (m[3] * a + m[4] * b + m[5] * d) * r; V[o + 2] = (m[6] * a + m[7] * b + m[8] * d) * r; V[o + 9] = a; V[o + 10] = b; V[o + 11] = d; V[o + 13] = e.elevation(p, c); V[o + 14] = 1 - k / APRON; });
  const near = (a, b) => { a *= STRIDE; b *= STRIDE; const x = V[a] - V[b], y = V[a + 1] - V[b + 1], z = V[a + 2] - V[b + 2]; return x * x + y * y + z * z < TEAR * TEAR; };
  const tri = (a, b, c) => { if (!near(a, b) || !near(b, c) || !near(a, c)) return; idx.push(a, b, c); const A = a * STRIDE, B = b * STRIDE, C = c * STRIDE, ux = V[B] - V[A], uy = V[B + 1] - V[A + 1], uz = V[B + 2] - V[A + 2], vx = V[C] - V[A], vy = V[C + 1] - V[A + 1], vz = V[C + 2] - V[A + 2], nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; for (const o of [A, B, C]) { V[o + 6] += nx; V[o + 7] += ny; V[o + 8] += nz; } };
  const quad = (u, c, v, o) => { const p = find(u, nb[8 * c + o]), q = find(u, nb[8 * c + (o + 1 & 7)]), s = find(u, nb[8 * c + (o + 2 & 7)]); if (q >= 0) { if (p >= 0) tri(v, p, q); if (s >= 0) tri(v, q, s); } else if (p >= 0 && s >= 0) tri(v, p, s); };
  const each = (u, c, v) => { const i = c % n, j = (c / n | 0) % n; quad(u, c, v, 0); if (i === 0 || j === 0 || i === n - 1 || j === n - 1) { quad(u, c, v, 2); quad(u, c, v, 4); quad(u, c, v, 6); } }; // each face edge needs both sides
  for (let i = 0; i < nc; i++) if (find(cr.uid[i], cr.cell[i]) === i) each(cr.uid[i], cr.cell[i], i); surf.forEach(([p, c], i) => each(p.uid, c, nc + i));
  return { V, idx: Uint32Array.from(idx), nc, surf };
}
/** Fill in where everything has moved to by the end of the step. `R0` holds each plate's orientation before it. */
export function crustMotion(t, moved, turn) {
  const { V, nc, surf } = t; for (let i = 0; i < nc; i++) { const o = i * STRIDE; V[o + 3] = moved[3 * i]; V[o + 4] = moved[3 * i + 1]; V[o + 5] = moved[3 * i + 2]; }
  surf.forEach(([p], i) => { const o = (nc + i) * STRIDE, m = turn.get(p.id), x = V[o], y = V[o + 1], z = V[o + 2]; V[o + 3] = m[0] * x + m[1] * y + m[2] * z; V[o + 4] = m[3] * x + m[4] * y + m[5] * z; V[o + 5] = m[6] * x + m[7] * y + m[8] * z; });
  return { verts: V, idx: t.idx };
}
export const turns = e => new Map(e.plates.filter(p => p.alive).map(p => [p.id, rotMat(p.w[0] * e.dt, p.w[1] * e.dt, p.w[2] * e.dt)]));
