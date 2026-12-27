// The craft: a thick puck with a grippy rim and eight brilliant-cut diamond windows. Radius 1, z up. Vertices: position, normal, colour.
export function shipMesh() {
  const out = [], V = (r, a, z) => [r * Math.cos(a), r * Math.sin(a), z], TAU = 2 * Math.PI;
  const tri = (a, b, c, col) => { const u = b.map((x, i) => x - a[i]), w = c.map((x, i) => x - a[i]); let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; const l = Math.hypot(...n); if (l < 1e-9) return; n = n.map(x => x / l); const m = [0, 1, 2].map(i => a[i] + b[i] + c[i]); if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < 0) { n = n.map(x => -x);[b, c] = [c, b]; } for (const p of [a, b, c]) out.push(...p, ...n, ...col); };
  const quad = (a, b, c, d, col) => { tri(a, b, c, col); tri(a, c, d, col); };
  const black = [.105, .11, .125], steel = [.36, .37, .39], orange = [.86, .33, .07], pane = [2, 0, 0], lamp = [3, 0, 0], N = 144;
  const ring = (r0, z0, r1, z1, col, n = N) => { for (let i = 0; i < n; i++) { const a = TAU * i / n, b = TAU * (i + 1) / n; quad(V(r0, a, z0), V(r0, b, z0), V(r1, b, z1), V(r1, a, z1), typeof col === 'function' ? col(i) : col); } };
  for (const s of [1, -1]) { // faces: deck plates, a hatch or port, bevels
    ring(.30, .36 * s, .33, .385 * s, orange, 64); ring(.33, .385 * s, .37, .385 * s, orange, 64); ring(.37, .385 * s, .39, .36 * s, orange, 64);
    ring(.39, .36 * s, .62, .36 * s, i => i % 18 < 1 ? steel : black); ring(.62, .36 * s, .64, .345 * s, steel); ring(.64, .345 * s, .84, .345 * s, i => i % 9 < 1 ? steel : [.15, .155, .17]); ring(.84, .345 * s, .87, .35 * s, orange); ring(.87, .35 * s, .955, .30 * s, black); ring(.955, .30 * s, 1, .235 * s, black);
    for (let i = 0; i < 8; i++) { const a = TAU * i / 8, b = TAU * (i + 1) / 8, m = (a + b) / 2; tri(V(0, 0, .385 * s), V(.17, a, .385 * s), V(.17, b, .385 * s), s > 0 ? steel : pane); tri(V(.17, a, .385 * s), V(.17, b, .385 * s), V(.30, m, .36 * s), s > 0 ? black : pane); tri(V(.17, a, .385 * s), V(.30, m, .36 * s), V(.30, m - TAU / 8, .36 * s), s > 0 ? black : pane); }
    for (let i = 0; i < 16; i++) { const a = TAU * (i + .5) / 16, d = .017; quad(V(.735 - d, a - d, .357 * s), V(.735 - d, a + d, .357 * s), V(.735 + d, a + d, .357 * s), V(.735 + d, a - d, .357 * s), steel); } // bolts
  }
  for (let i = 0; i < N; i++) { const g = i % 2 ? 1 : .972, a = TAU * i / N, b = TAU * (i + 1) / N, h = i % 2 ? .972 : 1; for (const [z0, z1] of [[-.235, -.03], [.03, .235]]) { quad(V(g, a, z0), V(g, b, z0), V(g, b, z1), V(g, a, z1), black); quad(V(g, b, z0), V(h, b, z0), V(h, b, z1), V(g, b, z1), black); } quad(V(1.004, a, -.03), V(1.004, b, -.03), V(1.004, b, .03), V(1.004, a, .03), orange); }
  const A = .235, B = .205; for (let w = 0; w < 8; w++) { // windows
    const c = TAU * w / 8, P = (k, i, r) => { const t = [[1, 0], [0, 1], [-1, 0], [0, -1]][i & 3]; return V(r, c + t[0] * A * k, t[1] * B * k); };
    for (let i = 0; i < 4; i++) { quad(P(1.16, i, .97), P(1.16, i + 1, .97), P(1.13, i + 1, 1.055), P(1.13, i, 1.055), orange); quad(P(1.13, i, 1.055), P(1.13, i + 1, 1.055), P(.96, i + 1, 1.055), P(.96, i, 1.055), steel); quad(P(.96, i, 1.055), P(.96, i + 1, 1.055), P(.93, i + 1, 1.02), P(.93, i, 1.02), black);
      const mid = P(.93, i, 1.02).map((v, k) => (v + P(.93, i + 1, 1.02)[k]) / 2), x = P(.5, i, 1.075), y = P(.5, i + 1, 1.075); tri(P(.93, i, 1.02), mid, x, pane); tri(mid, P(.93, i + 1, 1.02), y, pane); tri(mid, x, y, pane); tri(V(1.082, c, 0), x, y, pane); } }
  for (const a of [TAU / 16, TAU / 16 + Math.PI]) ring4(a); function ring4(a) { const z = .37; for (let i = 0; i < 8; i++) { const p = TAU * i / 8, q = TAU * (i + 1) / 8, o = V(.915, a, z - .03), f = (t, r, h) => [o[0] + r * Math.cos(t), o[1] + r * Math.sin(t), o[2] + h]; quad(f(p, .03, -.02), f(q, .03, -.02), f(q, .024, .035), f(p, .024, .035), lamp); tri(f(p, .024, .035), f(q, .024, .035), f(0, 0, .05), lamp); } } // beacons
  return new Float32Array(out);
}
