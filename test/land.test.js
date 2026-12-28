// Weathering moves crust from mountains to shores; it must not make any disappear.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { Engine } from '../src/engine/engine.js';
const load = () => { const b = readFileSync(new URL('../data/start.bin', import.meta.url)); return Engine.deserialize(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
test('weathering lowers mountains, builds shores and keeps every bit of crust', () => {
  const e = load(); e.prepare(); e.resolve(0); const { area, cells } = e.grid; let worn = 0, built = 0;
  for (const p of e.plates) if (p.alive) { const was = p.thick.slice(); e.scanPlate(p, 3, 2); let a = 0, b = 0; for (let c = 0; c < cells; c++) if (p.has[c]) { a += was[c] * area[c]; b += p.thick[c] * area[c]; if (p.thick[c] < was[c]) worn++; if (p.thick[c] > was[c]) built++; } assert.ok(Math.abs(b / a - 1) < 1e-5, `${p.name} went from ${a} to ${b}`); }
  assert.ok(worn > 100 && built > 100);
});
test('a scrap of plate that nothing touches cannot stop the engine, and is welded on', () => {
  const e = load(); e.prepare(); e.resolve(0); const big = e.plates.filter(p => p.alive).sort((a, b) => b.count - a.count)[0], q = e.newPlate(); q.R = big.R.slice(); let c = e.grid.cells >> 1; while (!big.has[c]) c++;
  big.has[c] = 0; big.count--; q.has[c] = 1; q.count = 1; q.thick[c] = 7; q.birth[c] = -50; e.contacts = e.contacts.filter(k => k.p !== q.id && k.q !== q.id); e.prepare(); assert.ok(e.plates.every(p => !p.alive || p.w.every(Number.isFinite))); assert.ok(Math.hypot(...q.w) < 1e-3);
  e.reorganize(); assert.equal(q.alive, false); for (let i = 0; i < 3; i++) e.step(); for (const o of e.owner) assert.ok(o >= 0 && e.plates[o].alive);
});
const globe = () => { const e = load(); e.prepare(); e.resolve(0); const p = e.plates.filter(p => p.alive).sort((a, b) => b.count - a.count), big = p[0], other = p[1], { nb, cells } = e.grid; // a round patch deep inside the largest plate
  let c = 0; for (; c < cells; c++) { let set = new Set([c]); for (let r = 0; r < 14 && big.has[c]; r++) for (const x of [...set]) for (let k = 0; k < 8; k++) set.add(nb[8 * x + k]); if ([...set].every(x => big.has[x]) && set.size > 500) break; }
  let set = new Set([c]); for (let r = 0; r < 6; r++) for (const x of [...set]) for (let k = 0; k < 8; k++) set.add(nb[8 * x + k]); return { e, big, other, set }; };
const hand = (e, big, q, set) => { const d = e.grid.dir; for (let c = 0; c < e.grid.cells; c++) if (big.has[e.cellAt(big, d[3 * c], d[3 * c + 1], d[3 * c + 2])] && set.has(e.cellAt(big, d[3 * c], d[3 * c + 1], d[3 * c + 2]))) e.owner[c] = q.id; for (const x of set) { big.has[x] = 0; big.count--; q.has[x] = 1; q.count++; q.thick[x] = big.thick[x]; q.birth[x] = big.birth[x]; } };
test('a small plate walled in by one other joins it, unchanged', () => {
  const { e, big, set } = globe(); e.enclaves(); const was = [...set].map(x => big.thick[x]), n = big.count, q = e.newPlate(); q.R = big.R.slice(); hand(e, big, q, set); assert.equal(q.count, set.size); e.enclaves(); assert.equal(q.alive, false); assert.equal(big.count, n); assert.deepEqual([...set].map(x => big.thick[x]), was);
});
test('a piece cut off inside another plate joins that plate; its parent lives on', () => {
  const { e, big, other, set } = globe(); e.enclaves(); const R = other.R; other.R = big.R; const free = [...set].every(x => !other.has[x]); other.R = R; if (!free) return; // needs an empty spot in the parent's own raster
  const d = e.grid.dir, piece = new Set(); for (const x of set) piece.add(x); const w = [...piece].map(x => { const m = big.R, a = d[3 * x], b = d[3 * x + 1], c = d[3 * x + 2]; return [m[0] * a + m[1] * b + m[2] * c, m[3] * a + m[4] * b + m[5] * c, m[6] * a + m[7] * b + m[8] * c]; }), before = other.count;
  for (const x of piece) { big.has[x] = 0; big.count--; } for (const v of w) { const k = e.cellAt(other, ...v); if (!other.has[k]) { other.has[k] = 1; other.count++; other.thick[k] = 35; other.birth[k] = -500; } e.owner[e.grid.index(...v)] = other.id; } assert.ok(other.count > before + 100);
  e.enclaves(); assert.ok(other.alive); assert.equal(other.count, before); assert.ok(w.filter(v => big.has[e.cellAt(big, ...v)]).length > .95 * w.length);
});
