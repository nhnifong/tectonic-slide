// Real orthonormal spherical harmonics on a Gauss-Legendre grid, scalar and vector (poloidal/toroidal).
export class SphHarm {
  constructor(lmax, nlat, nlon) {
    Object.assign(this, { lmax, nlat, nlon });
    this.theta = new Float64Array(nlat); this.w = new Float64Array(nlat);
    for (let i = 0; i < nlat; i++) {
      let x = Math.cos(Math.PI * (i + 0.75) / (nlat + 0.5)), dp = 1;
      for (let it = 0; it < 50; it++) {
        let p0 = 1, p1 = x; for (let k = 2; k <= nlat; k++) { const p = ((2 * k - 1) * x * p1 - (k - 1) * p0) / k; p0 = p1; p1 = p; }
        dp = nlat * (x * p1 - p0) / (x * x - 1); const dx = p1 / dp; x -= dx; if (Math.abs(dx) < 1e-15) break;
      }
      this.theta[i] = Math.acos(x); this.w[i] = 2 / ((1 - x * x) * dp * dp);
    }
    const mc = this.mStart = new Int32Array(lmax + 2); let k = 0;
    for (let m = 0; m <= lmax; m++) { mc[m] = k; k += lmax + 1 - m; } mc[lmax + 1] = k; const n = this.nlm = k;
    this.l = new Int32Array(n); this.m = new Int32Array(n);
    this.P = new Float64Array(nlat * n); this.D = new Float64Array(nlat * n); this.S = new Float64Array(nlat * n);
    for (let j = 0; j < nlat; j++) {
      const c = Math.cos(this.theta[j]), s = Math.sin(this.theta[j]); let pmm = Math.sqrt(1 / (4 * Math.PI));
      for (let m = 0; m <= lmax; m++) {
        if (m > 0) pmm *= Math.sqrt((2 * m + 1) / (2 * m)) * s * (m === 1 ? Math.SQRT2 : 1);
        let a = 0, b = pmm;
        for (let l = m; l <= lmax; l++) {
          const q = j * n + mc[m] + l - m; this.l[mc[m] + l - m] = l; this.m[mc[m] + l - m] = m;
          if (l > m) { const g = L => Math.sqrt((L * L - m * m) / (4 * L * L - 1)); const p = (c * b - (l - 1 > m ? g(l - 1) * a : 0)) / g(l); a = b; b = p; }
          this.P[q] = b;
          this.D[q] = (l * c * b - (l > m ? Math.sqrt((2 * l + 1) * (l * l - m * m) / (2 * l - 1)) * a : 0)) / s;
          this.S[q] = m * b / s;
        }
      }
    }
    // FFT tables
    const N = nlon; this.rev = new Int32Array(N); const bits = Math.log2(N);
    for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i >> b & 1) r |= 1 << (bits - 1 - b); this.rev[i] = r; }
    this.co = new Float64Array(N / 2); this.si = new Float64Array(N / 2);
    for (let i = 0; i < N / 2; i++) { this.co[i] = Math.cos(2 * Math.PI * i / N); this.si[i] = Math.sin(2 * Math.PI * i / N); }
    this.re = new Float64Array(N); this.im = new Float64Array(N);
    const M = lmax + 1; this.F = [0, 1, 2, 3].map(() => new Float64Array(M));
  }
  fft(sign) { // on this.re/this.im, input in natural order
    const { re, im, rev, co, si, nlon: N } = this;
    for (let i = 0; i < N; i++) { const r = rev[i]; if (r > i) { let t = re[i]; re[i] = re[r]; re[r] = t; t = im[i]; im[i] = im[r]; im[r] = t; } }
    for (let h = 1; h < N; h <<= 1) {
      const st = N / (2 * h);
      for (let k = 0; k < h; k++) {
        const c = co[k * st], s = sign * si[k * st];
        for (let a = k; a < N; a += 2 * h) { const b = a + h, x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y; }
      }
    }
  }
  /** cos/sin longitude integrals of two real rows a, b. */
  rows(a, ao, b, bo) {
    const N = this.nlon, { re, im } = this, [ac, as, bc, bs] = this.F, q = Math.PI / N;
    for (let i = 0; i < N; i++) { re[i] = a[ao + i]; im[i] = b[bo + i]; }
    this.fft(-1);
    for (let m = 0; m <= this.lmax; m++) {
      const k = m ? N - m : 0;
      ac[m] = (re[m] + re[k]) * q; as[m] = -(im[m] - im[k]) * q; bc[m] = (im[m] + im[k]) * q; bs[m] = (re[m] - re[k]) * q;
    }
  }
  /** Inverse of rows(): writes two real rows from cos/sin series in this.F. */
  unrows(a, ao, b, bo) {
    const N = this.nlon, { re, im } = this, [ac, as, bc, bs] = this.F; re.fill(0); im.fill(0);
    re[0] = ac[0]; im[0] = bc[0];
    for (let m = 1; m <= this.lmax; m++) { // X_m = (c - i s)/2 for each real series; pack a + i b
      re[m] = (ac[m] + bs[m]) / 2; im[m] = (bc[m] - as[m]) / 2; re[N - m] = (ac[m] - bs[m]) / 2; im[N - m] = (as[m] + bc[m]) / 2;
    }
    this.fft(1);
    for (let i = 0; i < N; i++) { a[ao + i] = re[i]; b[bo + i] = im[i]; }
  }
  analyze(f, off, c, s) {
    const { nlat, nlon, nlm, P, m: ms } = this, [ac, as] = this.F; c.fill(0); s.fill(0);
    for (let j = 0; j < nlat; j++) {
      this.rows(f, off + j * nlon, f, off + j * nlon); const w = this.w[j], o = j * nlm;
      for (let q = 0; q < nlm; q++) { const p = w * P[o + q], m = ms[q]; c[q] += p * ac[m]; s[q] += p * as[m]; }
    }
  }
  /** Vector analysis: (vθ, vφ) -> poloidal (sc, ss) on ∇Y and toroidal (tc, ts) on r×∇Y. */
  analyzeVec(vt, vp, sc, ss, tc, ts) {
    const { nlat, nlon, nlm, D, S, m: ms, l } = this, [ac, as, bc, bs] = this.F; sc.fill(0); ss.fill(0); tc.fill(0); ts.fill(0);
    for (let j = 0; j < nlat; j++) {
      this.rows(vt, j * nlon, vp, j * nlon); const w = this.w[j], o = j * nlm;
      for (let q = 1; q < nlm; q++) {
        const d = w * D[o + q], e = w * S[o + q], m = ms[q];
        sc[q] += d * ac[m] - e * bs[m]; ss[q] += d * as[m] + e * bc[m]; tc[q] += e * as[m] + d * bc[m]; ts[q] += -e * ac[m] + d * bs[m];
      }
    }
    for (let q = 1; q < nlm; q++) { const i = 1 / (l[q] * (l[q] + 1)); sc[q] *= i; ss[q] *= i; tc[q] *= i; ts[q] *= i; }
  }
  synthesizeVec(rc, rs, sc, ss, tc, ts, vr, vt, vp, off) {
    const { nlat, nlon, nlm, P, D, S, m: ms } = this, [ac, as, bc, bs] = this.F;
    for (let j = 0; j < nlat; j++) {
      const o = j * nlm; ac.fill(0); as.fill(0); bc.fill(0); bs.fill(0);
      for (let q = 1; q < nlm; q++) {
        const d = D[o + q], e = S[o + q], m = ms[q];
        ac[m] += sc[q] * d - ts[q] * e; as[m] += ss[q] * d + tc[q] * e; bc[m] += ss[q] * e + tc[q] * d; bs[m] += -sc[q] * e + ts[q] * d;
      }
      this.unrows(vt, off + j * nlon, vp, off + j * nlon);
      ac.fill(0); as.fill(0); bc.fill(0); bs.fill(0);
      for (let q = 1; q < nlm; q++) { const p = P[o + q], m = ms[q]; ac[m] += rc[q] * p; as[m] += rs[q] * p; }
      this.unrows(vr, off + j * nlon, this.dump ||= new Float64Array(nlon), 0);
    }
  }
}
