// The sinking-crust sheet, volcanoes and earthquakes are for looking at. They must follow the planet and never steer it.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { Engine } from '../src/engine/engine.js'; import { R, R_CMB } from '../src/engine/earth.js'; import { crustTopology, crustMotion, turns, STRIDE } from '../src/engine/crustmesh.js'; import { Hazards } from '../src/engine/hazards.js';
const load = () => { const b = readFileSync(new URL('../data/start.bin', import.meta.url)); return Engine.deserialize(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const same = (a, b, n, what) => { let d = 0; for (let i = 0; i < n; i++) if (a[i] !== b[i]) d++; assert.equal(d, 0, `${what}: ${d} of ${n} differ`); };

test('tracking sunken crust and choosing hazards leaves the planet exactly the same', () => {
  const a = load(), b = load(), h = new Hazards(); b.addCrust = () => { }; b.nc = 0;
  for (let i = 0; i < 24; i++) { h.update(a, a.dt); h.quakes(a); if (i % 6 === 0) crustTopology(a); a.step(true); b.step(); }
  assert.ok(a.nc > 10000 && b.nc === 0); assert.equal(a.rng.s, b.rng.s); assert.equal(a.nt, b.nt); for (const k of ['x', 'y', 'z', 'm', 'sub', 'over']) same(a.tr[k], b.tr[k], a.nt, k); same(a.owner, b.owner, a.grid.cells, 'owner');
  a.plates.forEach((p, i) => { assert.equal(p.alive, b.plates[i].alive); if (p.alive) assert.deepEqual([...p.w], [...b.plates[i].w]); });
});
test('the sheet joins the plate outside, stays in the mantle and does not jump between steps', () => {
  const e = load(); let end = null;
  for (let s = 0; s < 6; s++) {
    const t = crustTopology(e), turn = turns(e), { V, idx, nc } = t; assert.ok(idx.length / 3 > 50000, `${idx.length / 3} triangles`); let joins = 0;
    if (end) { const now = new Map(); for (let i = 0; i < nc; i++) { const k = e.cr.uid[i] * 1e6 + e.cr.cell[i]; now.has(k) ? now.get(k).push(i) : now.set(k, [i]); } let far = 0, n = 0; for (const [k, ...p] of end) { const l = now.get(k); if (!l) continue; n++; far = Math.max(far, Math.min(...l.map(i => Math.hypot(e.cr.x[i] - p[0], e.cr.y[i] - p[1], e.cr.z[i] - p[2])))); } /* one cell of a plate can go down more than once */ assert.ok(n > 10000 && far < 1e-3, `jump of ${far} km over ${n}`); }
    for (let i = 0; i < idx.length; i += 3) { const k = (idx[i] < nc) + (idx[i + 1] < nc) + (idx[i + 2] < nc); if (k === 1 || k === 2) joins++; } assert.ok(joins > 1000, `${joins} triangles join the sheet to its plate`);
    for (let i = 0; i < nc; i++) { const r = Math.hypot(V[i * STRIDE], V[i * STRIDE + 1], V[i * STRIDE + 2]); assert.ok(r > R_CMB - 1 && r < R + 1, `radius ${r}`); }
    const uid = e.cr.uid.slice(0, nc), cell = e.cr.cell.slice(0, nc), { crust1 } = e.step(true), m = crustMotion(t, crust1, turn).verts; for (let i = 0; i < m.length; i++) if (!Number.isFinite(m[i])) assert.fail(`vertex value ${i} is ${m[i]}`);
    end = []; for (let i = 0; i < nc; i++) end.push([uid[i] * 1e6 + cell[i], crust1[3 * i], crust1[3 * i + 1], crust1[3 * i + 2]]);
  }
});
test('saving keeps the sunken crust', () => { const a = load(); a.step(); const s = a.serialize(), b = Engine.deserialize(s.buffer.slice(s.byteOffset, s.byteOffset + s.length)); assert.equal(a.nc, b.nc); for (const k of ['x', 'y', 'z', 'age', 'elev', 'uid', 'cell', 'sub', 'over']) same(a.cr[k], b.cr[k], a.nc, k); });
test('volcanoes stand on plates near trenches or upwellings, and quakes stop at about 700 km', () => {
  const e = load(); e.prepare(); e.resolve(0); const h = new Hazards(), v = h.update(e, .5), q = h.quakes(e), arcs = e.contacts.filter(c => c.kind === 'subduct'); let arc = 0, hot = 0;
  for (const x of h.vol) { assert.ok(e.plates[x.plate].has[e.grid.index(...x.m)]); if (x.kind) { hot++; assert.ok(h.rise(e, x.w) > 1); } else { arc++; const d = Math.min(...arcs.map(c => Math.acos(Math.min(1, c.x[0] * x.w[0] + c.x[1] * x.w[1] + c.x[2] * x.w[2])) * R)); assert.ok(d < 400, `${d} km from a trench`); } }
  console.log(`${arc} arc volcanoes, ${hot} hotspots, ${q.length / 5} quake sites`); assert.ok(arc > 40 && v.length === 7 * h.vol.length && q.length > 500);
  for (let i = 0; i < q.length; i += 5) { const r = Math.hypot(q[i], q[i + 1], q[i + 2]); assert.ok(r > R - 700 && r < R + 1); assert.ok(q[i + 3] < 700 && q[i + 4] >= 0 && q[i + 4] <= 1); }
});
