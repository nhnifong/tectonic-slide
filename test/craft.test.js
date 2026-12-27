import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { Engine } from '../src/engine/engine.js'; import { R, R_TOP } from '../src/engine/earth.js'; import { mulMV, rotMat } from '../src/engine/math.js';
const load = () => { const b = readFileSync(new URL('../data/start.bin', import.meta.url)); return Engine.deserialize(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };

test('an anchored craft follows its plate exactly, then rides the slab into the mantle', () => {
  const e = load(); e.prepare(); e.resolve(0); const site = e.trenchSites()[0]; assert.ok(site); assert.ok(e.anchorCraft(site.plate, site.m, 0));
  let last = -1, entered = 0, trail = [], neighbour = -1, sep = 0;
  for (let i = 0; i < 110; i++) {
    const before = e.craft.mode; e.step(); const c = e.craftReport(), v = Math.hypot(...c.vel) / 10;
    if (before === 'anchored' && c.mode === 'anchored') { const w = mulMV(e.plates[c.plate].R, c.m); for (let k = 0; k < 3; k++) assert.ok(Math.abs(w[k] * (R - c.depth) - c.pos[k]) < 1e-6); }
    if (c.mode === 'subducting' && !entered) { entered = e.time; let b = 1e9; for (let j = 0; j < e.nt; j++) { if (e.tr.sub[j] !== c.sub) continue; const d = Math.hypot(e.tr.x[j] - c.pos[0], e.tr.y[j] - c.pos[1], e.tr.z[j] - c.pos[2]); if (d < b) { b = d; neighbour = j; } } assert.ok(b < 120, `nearest slab rock ${b} km`); }
    if (entered && i % 8 === 0) trail.push(`${(e.time - entered).toFixed(0)}Myr ${c.depth.toFixed(0)}km ${v.toFixed(1)}cm/yr ${c.T.toFixed(0)}K ${c.P.toFixed(1)}GPa ${c.mode}`);
    if (c.mode === 'subducting') { assert.ok(c.depth >= last - 30, `sinking: ${last} -> ${c.depth}`); last = c.depth; } assert.ok(v < 40, `speed ${v}`);
  }
  console.log(trail.join('\n')); assert.ok(entered > 0, 'reached the trench'); assert.ok(last > 300 || e.craft.mode !== 'subducting', `depth ${last}`);
});
test('a craft lifted by an upwelling freezes into the plate above and is carried by it', () => {
  const e = load(); e.prepare(); const o = [0, 0, 0]; let best = null; // strongest upwelling just under the plates
  for (let c = 0; c < e.grid.cells; c += 37) { const d = [0, 1, 2].map(k => e.grid.dir[3 * c + k]), r = R - 142; e.flowAt(d[0] * r, d[1] * r, d[2] * r, o); const v = o[0] * d[0] + o[1] * d[1] + o[2] * d[2]; if (!best || v > best.v) best = { v, d, r }; }
  e.craft = { mode: 'mantle', sub: -1, over: -1, depth: 142, pos: best.d.map(v => v * best.r), T: 1900 };
  for (let i = 0; i < 60 && e.craft.mode === 'mantle'; i++) e.step(); assert.equal(e.craft.mode, 'anchored'); const d = e.craftReport().depth, p0 = e.craft.pos.slice(); assert.ok(d > 95 && d < 140, `depth ${d}`); e.step(); const q = e.craftReport(); assert.equal(q.mode, 'anchored'); assert.ok(Math.abs(q.depth - d) < 1e-6); assert.ok(Math.hypot(...q.pos.map((v, i) => v - p0[i])) > .1, 'carried by the plate');
});
