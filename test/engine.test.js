import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { Engine } from '../src/engine/engine.js'; import { R, R_TOP } from '../src/engine/earth.js'; import { mulMV, rotMat } from '../src/engine/math.js';
const load = () => { const b = readFileSync(new URL('../data/start.bin', import.meta.url)); return Engine.deserialize(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };

test('plates move at Earth-like speeds without being told to', () => {
  const e = load(); e.step(); e.step(); const s = e.summary();
  assert.ok(s.meanSpeed > 1 && s.meanSpeed < 8, `mean ${s.meanSpeed}`); assert.ok(s.maxSpeed < 18.1); assert.ok(s.subduction > .8 && s.subduction < 7, `subduction ${s.subduction}`);
});
test('save and load resume identically', () => {
  const a = load(), s = a.serialize(), b = Engine.deserialize(s.buffer); a.step(); b.step();
  assert.equal(a.nt, b.nt); a.plates.forEach((p, i) => { if (p.alive) for (let k = 0; k < 9; k++) assert.equal(p.R[k], b.plates[i].R[k]); });
});
test('every place on the surface belongs to exactly one live plate', () => { const e = load(); for (let i = 0; i < 4; i++) e.step(); for (const o of e.owner) assert.ok(o >= 0 && e.plates[o].alive); });
test('real-time rotations are not lost to rounding', () => { const w = 1e-20; assert.equal(rotMat(0, 0, w)[3], w); });
