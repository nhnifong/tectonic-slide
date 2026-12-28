// The way to the centre: improbable by falling, possible by steering, and never a push on the planet itself.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { Engine } from '../src/engine/engine.js'; import { Doors, softness } from '../src/engine/doors.js'; import { Core, GOAL, GROW_ANGLE } from '../src/engine/core.js'; import { R, R_CMB, R_ICB } from '../src/engine/earth.js'; import { mulberry, randomDir, norm, cross } from '../src/engine/math.js';
const load = () => { const b = readFileSync(new URL('../data/start.bin', import.meta.url)); return Engine.deserialize(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const start = () => { const e = load(); e.prepare(); e.resolve(0); const d = new Doors(5); d.update(e, .5); return { e, d }; };
const loose = (e, dir, r) => { e.craft = { mode: 'mantle', pos: dir.map(v => v * r), vel: [0, 0, 0], sub: -1, over: -1, T: 2500, depth: R - r }; };

test('a heavy craft falls through a door, and nowhere else', () => {
  const { e, d } = start(); assert.ok(d.list.length >= 4); const q = d.list[0].d; e.ballast = 1; loose(e, q, R_CMB + 60); e.updateCraft(4); assert.equal(e.craft.mode, 'core');
  e.ballast = 0; loose(e, q, R_CMB + 20); e.updateCraft(4); assert.notEqual(e.craft.mode, 'core', 'an even craft stays out');
  const g = mulberry(1); let n = 0; e.ballast = 1; for (let i = 0; i < 40; i++) { const p = randomDir(g); if (d.list.some(q => q.d[0] * p[0] + q.d[1] * p[1] + q.d[2] * p[2] > Math.cos(700 / R_CMB))) continue; n++; loose(e, p, R_CMB + 10); e.updateCraft(5); assert.equal(e.craft.mode, 'mantle'); assert.ok(Math.hypot(...e.craft.pos) >= R_CMB + 4.99); } assert.ok(n > 20);
});
test('ballast sinks or lifts the craft and the heading turns that into sideways motion', () => {
  const { e } = start(); const dir = norm([.6, .5, .3]), r = R - 2000, end = (b, h) => { e.ballast = b; e.heading = h; loose(e, dir, r); e.updateCraft(5); return e.craft.pos; };
  const a = end(0, 0), h = end(1, 0), l = end(-1, 0), east = end(1, Math.PI / 2), rad = p => Math.hypot(...p); assert.ok(rad(h) < rad(a) - 10 && rad(l) > rad(a) + 10); assert.ok(h[2] > a[2] + 5, 'north'); const E = norm(cross([0, 0, 1], dir)); assert.ok(east.reduce((s, v, i) => s + (v - a[i]) * E[i], 0) > 20, 'east');
});
test('the helm and the doors leave the planet exactly the same', () => {
  const run = play => { const { e, d } = start(), s = e.trenchSites()[0]; e.anchorCraft(s.plate, s.m, 0); for (let i = 0; i < 20; i++) { if (play) { d.update(e, .5); e.ballast = 1; e.heading = i; } e.step(); if (play) e.forecast(); } return e; }, a = run(false), b = run(true);
  assert.equal(a.rng.s, b.rng.s); assert.equal(a.nt, b.nt); let n = 0; for (let i = 0; i < a.nt; i++) if (a.tr.x[i] !== b.tr.x[i] || a.tr.m[i] !== b.tr.m[i]) n++; assert.equal(n, 0);
});
test('the forecast is what happens when nothing changes', () => {
  const c = new Core(5); c.enter([3000, 500, 900]); c.ballast = .4; c.heading = 2; const f = c.forecast(300).pts; for (let t = 0; t < 120; t += 6) c.step(6e-6); const k = 3 * 20; assert.ok(Math.hypot(...c.pos.map((v, i) => v - f[k + i])) < .5);
});
test('the inner core takes in ships on its growing side only, and the middle of that side leads to the centre', () => {
  const at = off => { const c = new Core(5), p = norm(cross(c.grow, [0, 0, 1])), r = R_ICB + 1; c.enter([1, 0, 0]); c.pos = c.grow.map((v, i) => r * (Math.cos(off) * v + Math.sin(off) * p[i])); c.ballast = 1; let e = null; for (let i = 0; i < 40 && !e; i++) e = c.step(1e-6); return [c, e]; };
  let [c, e] = at(.1); assert.equal(e, 'frozen'); e = null; for (let i = 0; i < 200 && !e; i++) e = c.step(.5); assert.equal(e, 'centre'); assert.ok(Math.hypot(...c.pos) < GOAL);
  [c, e] = at(1); assert.equal(e, 'frozen'); c.ballast = .3; assert.ok(c.forecast().miss > GOAL, 'a light ship from the edge misses'); [c, e] = at(GROW_ANGLE + .5); assert.equal(e, null); assert.ok(Math.hypot(...c.pos) > R_ICB + 100, 'floats on the dense layer');
  c.ballast = -1; [c, e] = at(1); c.ballast = -1; for (let i = 0; i < 400 && e !== 'melted'; i++) e = c.step(1); assert.equal(e, 'melted', 'a ship that missed can get out and try again');
});
test('a heavy ship in the inner core never comes to rest short of the goal', () => {
  for (const off of [0, .3, .6, .9, 1.1]) for (const dt of [.05, .67, 4]) { const c = new Core(5), p = norm(cross(c.grow, [0, 0, 1])); c.pos = c.grow.map((v, i) => (R_ICB - 1) * (Math.cos(off) * v + Math.sin(off) * p[i])); c.where = 'inner'; c.ballast = 1; let e = null, t = 0; for (; t < 200 && e !== 'centre'; t += dt) e = c.step(dt); assert.equal(e, 'centre', `from ${off} rad in steps of ${dt}`); for (t = 0; t < 1500; t += dt) e = c.step(dt); assert.equal(e, 'centre', 'and it stays'); assert.ok(c.pos.every(Number.isFinite)); }
});
