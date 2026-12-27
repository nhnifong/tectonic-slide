export function mulberry(seed) {
  const f = () => { let t = (f.s = (f.s + 0x6D2B79F5) | 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.s = seed | 0; return f;
}
export function randomDir(rng) {
  const z = 2 * rng() - 1, a = 2 * Math.PI * rng(), s = Math.sqrt(1 - z * z);
  return [s * Math.cos(a), s * Math.sin(a), z];
}
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Row-major rotation matrix for the rotation vector w (rad). Accurate for the ~1e-24 rad angles of real time. */
export function rotMat(wx, wy, wz) {
  const t2 = wx * wx + wy * wy + wz * wz, t = Math.sqrt(t2);
  const s = t < 1e-4 ? 1 - t2 / 6 : Math.sin(t) / t, c = t < 1e-4 ? 0.5 - t2 / 24 : (1 - Math.cos(t)) / t2;
  return [1 - c * (wy * wy + wz * wz), c * wx * wy - s * wz, c * wx * wz + s * wy,
    c * wx * wy + s * wz, 1 - c * (wx * wx + wz * wz), c * wy * wz - s * wx,
    c * wx * wz - s * wy, c * wy * wz + s * wx, 1 - c * (wx * wx + wy * wy)];
}
export function matMul(a, b) {
  const o = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
  return o;
}
export const mulMV = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
export const mulTV = (m, v) => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];
/** Gram-Schmidt, so thousands of small steps do not shear a plate. */
export function orthonormalize(m) {
  const a = norm([m[0], m[1], m[2]]), d = a[0] * m[3] + a[1] * m[4] + a[2] * m[5];
  const b = norm([m[3] - d * a[0], m[4] - d * a[1], m[5] - d * a[2]]), c = cross(a, b);
  return [...a, ...b, ...c];
}

const h3 = (x, y, z, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(s, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); h = Math.imul(h ^ (h >>> 16), 1597334677); return ((h ^ (h >>> 15)) >>> 0) / 4294967295; };
export function noise(x, y, z, s) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); let fx = x - X, fy = y - Y, fz = z - Z;
  fx *= fx * (3 - 2 * fx); fy *= fy * (3 - 2 * fy); fz *= fz * (3 - 2 * fz);
  let o = 0;
  for (let i = 0; i < 8; i++) { const a = i & 1, b = (i >> 1) & 1, c = i >> 2; o += (a ? fx : 1 - fx) * (b ? fy : 1 - fy) * (c ? fz : 1 - fz) * h3(X + a, Y + b, Z + c, s); }
  return 2 * o - 1;
}
export function fbm(x, y, z, s, oct = 4) { let a = 1, f = 1, o = 0, n = 0; for (let i = 0; i < oct; i++) { o += a * noise(x * f, y * f, z * f, s + i); n += a; a *= 0.5; f *= 2.03; } return o / n; }

/** Solve A x = B in place (A n×n row-major, B n×k), partial pivoting. Skips zero multipliers, so banded systems are cheap. */
export function solveDense(A, B, n, k) {
  for (let c = 0; c < n; c++) {
    let p = c, best = Math.abs(A[c * n + c]);
    for (let r = c + 1; r < n; r++) { const v = Math.abs(A[r * n + c]); if (v > best) { best = v; p = r; } }
    if (!(best > 0)) throw new Error('singular system');
    if (p !== c) {
      for (let j = c; j < n; j++) { const t = A[c * n + j]; A[c * n + j] = A[p * n + j]; A[p * n + j] = t; }
      for (let j = 0; j < k; j++) { const t = B[c * k + j]; B[c * k + j] = B[p * k + j]; B[p * k + j] = t; }
    }
    const inv = 1 / A[c * n + c];
    for (let r = c + 1; r < n; r++) {
      const f = A[r * n + c] * inv; if (f === 0) continue;
      for (let j = c + 1; j < n; j++) A[r * n + j] -= f * A[c * n + j];
      for (let j = 0; j < k; j++) B[r * k + j] -= f * B[c * k + j];
    }
  }
  for (let r = n - 1; r >= 0; r--) for (let j = 0; j < k; j++) {
    let s = B[r * k + j]; for (let c = r + 1; c < n; c++) s -= A[r * n + c] * B[c * k + j];
    B[r * k + j] = s / A[r * n + r];
  }
  return B;
}
