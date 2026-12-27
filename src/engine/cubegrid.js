// Equiangular cube-sphere raster. The same mapping is mirrored in GLSL (shaders.js: cubeUV).
export const FACES = [ // F, U, V
  [1, 0, 0, 0, 1, 0, 0, 0, 1], [-1, 0, 0, 0, -1, 0, 0, 0, 1], [0, 1, 0, -1, 0, 0, 0, 0, 1],
  [0, -1, 0, 1, 0, 0, 0, 0, 1], [0, 0, 1, 0, 1, 0, -1, 0, 0], [0, 0, -1, 0, 1, 0, 1, 0, 0]];
const Q = 4 / Math.PI;
export class CubeGrid {
  constructor(n) {
    this.n = n; const c = this.cells = 6 * n * n;
    this.dir = new Float64Array(3 * c); this.area = new Float64Array(c); this.nb = new Int32Array(8 * c);
    this.size = Math.sqrt(4 * Math.PI / c);
    for (let f = 0, k = 0; f < 6; f++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++, k++) {
      const d = this.at(f, i, j); this.dir.set(d, 3 * k);
      const X = Math.tan(((i + .5) / n * 2 - 1) / Q), Y = Math.tan(((j + .5) / n * 2 - 1) / Q);
      this.area[k] = (Math.PI / 2 / n) ** 2 * (1 + X * X) * (1 + Y * Y) / Math.pow(1 + X * X + Y * Y, 1.5);
    }
    const O = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
    for (let f = 0, k = 0; f < 6; f++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++, k++) for (let o = 0; o < 8; o++) {
      const a = i + O[o][0], b = j + O[o][1];
      if (a >= 0 && b >= 0 && a < n && b < n) this.nb[8 * k + o] = (f * n + b) * n + a;
      else { const d = this.at(f, a, b); this.nb[8 * k + o] = this.index(d[0], d[1], d[2]); }
    }
  }
  /** Direction of cell (i, j) of a face; i and j may lie outside the face (gutter). */
  at(f, i, j) {
    const n = this.n, F = FACES[f], a = Math.tan(((i + .5) / n * 2 - 1) / Q), b = Math.tan(((j + .5) / n * 2 - 1) / Q);
    const x = F[0] + a * F[3] + b * F[6], y = F[1] + a * F[4] + b * F[7], z = F[2] + a * F[5] + b * F[8], l = Math.sqrt(x * x + y * y + z * z);
    return [x / l, y / l, z / l];
  }
  index(x, y, z) {
    const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z), n = this.n; let f, u, v;
    if (ax >= ay && ax >= az) { if (x > 0) { f = 0; u = y / x; v = z / x; } else { f = 1; u = y / x; v = -z / x; } }
    else if (ay >= az) { if (y > 0) { f = 2; u = -x / y; v = z / y; } else { f = 3; u = -x / y; v = -z / y; } }
    else if (z > 0) { f = 4; u = y / z; v = -x / z; } else { f = 5; u = -y / z; v = -x / z; }
    let i = ((Math.atan(u) * Q + 1) * 0.5 * n) | 0, j = ((Math.atan(v) * Q + 1) * 0.5 * n) | 0;
    if (i >= n) i = n - 1; if (j >= n) j = n - 1;
    return (f * n + j) * n + i;
  }
}
