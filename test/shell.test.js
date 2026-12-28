// The flow chart must show the same flow that carries the ship, and the ball must steer where it is pulled.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { Engine } from '../src/engine/engine.js'; import { R } from '../src/engine/earth.js'; import { norm, cross } from '../src/engine/math.js'; import { Ball } from '../src/ball.js';
test('the chart matches the flow the ship feels', () => {
  const b = readFileSync(new URL('../data/start.bin', import.meta.url)), e = Engine.deserialize(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); e.prepare();
  for (const r of [R - 900, R - 2000, R - 2880]) { const s = e.shell(r), v = [0, 0, 0]; assert.ok(s.rms > 0); let worst = 0; for (let k = 130; k < s.nlat * s.nlon - 130; k += 37) { const d = [0, 1, 2].map(i => e.gridDirs[9 * k + i]); e.flowAt(...d.map(x => x * r), v); worst = Math.max(worst, Math.hypot(...v.map((x, i) => x - s.data[4 * k + i]))); if (r === R - 2000) worst = Math.max(worst, Math.abs(v[0] * d[0] + v[1] * d[1] + v[2] * d[2] - s.data[4 * k + 3])); } assert.ok(worst < 2.5, `off by ${worst} km/Myr at ${R - r} km`); }
});
test('pulling the ball towards a side of the screen steers to that side, from above and below', () => {
  const ball = new Ball({ getContext: () => null }), pos = norm([.5, .3, .6]).map(v => v * 4000), u = norm(pos), e = norm(cross([0, 0, 1], u)), n = cross(u, e), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
  for (const el of [1.2, .6, .3, -.6, -1.2]) for (const az of [0, 1, 2.5, 4]) {
    const fwd = u.map((v, i) => -(v * Math.sin(el) + (e[i] * Math.cos(az) + n[i] * Math.sin(az)) * Math.cos(el))), right = norm(cross(fwd, u)), up = cross(right, fwd); ball.frame(pos, { fwd, right, up });
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1], [.6, .5]]) { const h = ball.heading(x, y), d = e.map((v, i) => v * Math.sin(h) + n[i] * Math.cos(h)), X = dot(d, right), Y = dot(d, up); assert.ok(X * x + Y * y > 0, `el ${el} az ${az} pull ${x},${y} goes ${X.toFixed(2)},${Y.toFixed(2)}`); if (!y) assert.ok(Math.abs(X) > .999); if (!x) assert.ok(Math.abs(X) < 1e-6); }
  }
});
