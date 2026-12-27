// Instantaneous creeping (Stokes) flow of a spherical shell with depth-dependent viscosity.
// Each harmonic degree is a 4-variable ODE in radius (Hager & O'Connell 1981). We solve it once per
// degree for unit loads and unit surface motion, then every timestep is only matrix products.
import { R_TOP, R_CMB, R, G, MS_TO_KMMYR } from './earth.js';
import { solveDense } from './math.js';
const ETA0 = 1e21;
/** Viscosity (Pa s) with depth: weak asthenosphere, stiff lower mantle, weak D". */
export function viscosity(depth) {
  return ETA0 * (depth < 300 ? 0.1 : depth < 410 ? 0.3 : depth < 660 ? 0.6 : depth < 2600 ? 30 : 8);
}
export class Stokes {
  constructor(lmax, nr, visc = viscosity) {
    Object.assign(this, { lmax, nr }); const a = R_TOP;
    this.r = Float64Array.from({ length: nr }, (_, i) => R_CMB + (R_TOP - R_CMB) * i / (nr - 1));
    const M = lmax + 1, nn = nr * nr;
    this.Kr = new Float64Array(M * nn); this.Kh = new Float64Array(M * nn);  // flow at i from load at j (km/Myr per kg/m3)
    this.Sr = new Float64Array(M * nr); this.Sh = new Float64Array(M * nr); this.St = new Float64Array(M * nr); // from unit surface motion
    this.Kf = new Float64Array(M * nr);                                      // surface shear stress from load (Pa per kg/m3)
    this.Zp = new Float64Array(M); this.Zt = new Float64Array(M);            // surface shear stress from surface motion (Pa per km/Myr)
    const sub = 2, N = (nr - 1) * sub + 1, h = (1 - R_CMB / a) / (N - 1);
    const am = a * 1000, vScale = G * am * am / ETA0 * MS_TO_KMMYR, zScale = ETA0 / am / MS_TO_KMMYR, fScale = G * am;
    for (let l = 1; l <= lmax; l++) {
      const L = l * (l + 1), n = 4 * N, k = nr + 1, A = new Float64Array(n * n), B = new Float64Array(n * k);
      let row = 0; const set = (r, c, v) => { A[r * n + c] += v; };
      set(row++, 0, 1); set(row++, 3, 1);                                    // core: no flow through, free slip
      for (let i = 0; i < N - 1; i++) {
        const x = R_CMB / a + (i + .5) * h, e = visc(R - x * a) / ETA0;
        const m = [[-2 / x, L / x, 0, 0], [-1 / x, 1 / x, 0, 1 / e], [12 * e / x / x, -6 * e * L / x / x, 0, L / x], [-6 * e / x / x, 2 * e * (2 * L - 1) / x / x, -1 / x, -3 / x]];
        for (let v = 0; v < 4; v++, row++) {
          set(row, 4 * i + v, -1); set(row, 4 * i + 4 + v, 1);
          for (let c = 0; c < 4; c++) { set(row, 4 * i + c, -h / 2 * m[v][c]); set(row, 4 * i + 4 + c, -h / 2 * m[v][c]); }
          if (v === 2) { const p = (i + .5) / sub, j = Math.floor(p); B[row * k + j] += h * (1 - p + j); B[row * k + j + 1] += h * (p - j); }
        }
      }
      set(row++, 4 * (N - 1), 1); set(row, 4 * (N - 1) + 1, 1); B[row * k + nr] = 1; // top: prescribed plate motion
      solveDense(A, B, n, k);
      const o = l * nn;
      for (let i = 0; i < nr; i++) {
        const q = 4 * i * sub;
        for (let j = 0; j < nr; j++) { this.Kr[o + i * nr + j] = B[q * k + j] * vScale; this.Kh[o + i * nr + j] = B[(q + 1) * k + j] * vScale; }
        this.Sr[l * nr + i] = B[q * k + nr]; this.Sh[l * nr + i] = B[(q + 1) * k + nr];
      }
      const t = 4 * (N - 1) + 3; for (let j = 0; j < nr; j++) this.Kf[l * nr + j] = B[t * k + j] * fScale; this.Zp[l] = B[t * k + nr] * zScale;
      // toroidal part: driven by plate spin and strike-slip only
      const n2 = 2 * N, A2 = new Float64Array(n2 * n2), B2 = new Float64Array(n2); A2[1] = 1; row = 1;
      for (let i = 0; i < N - 1; i++) {
        const x = R_CMB / a + (i + .5) * h, e = visc(R - x * a) / ETA0, m = [[1 / x, 1 / e], [(L - 2) * e / x / x, -3 / x]];
        for (let v = 0; v < 2; v++, row++) for (let c = 0; c < 2; c++) { A2[row * n2 + 2 * i + c] = (v === c ? -1 : 0) - h / 2 * m[v][c]; A2[row * n2 + 2 * i + 2 + c] = (v === c ? 1 : 0) - h / 2 * m[v][c]; }
      }
      A2[row * n2 + 2 * (N - 1)] = 1; B2[row] = 1; solveDense(A2, B2, n2, 1);
      for (let i = 0; i < nr; i++) this.St[l * nr + i] = B2[2 * i * sub]; this.Zt[l] = B2[n2 - 1] * zScale;
    }
  }
}
