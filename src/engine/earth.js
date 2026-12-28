// Reference Earth: PREM density, gravity-integrated pressure, geotherm.
// Engine units: km and Myr. 1 cm/yr = 10 km/Myr.
export const R = 6371, R_CMB = 3480, R_ICB = 1221.5;
export const LITHO = 100;                 // km, plate thickness used as the top of the flowing mantle
export const R_TOP = R - LITHO;
export const YEAR_S = 3.15576e7;
export const MS_TO_KMMYR = 3.15576e10;    // m/s -> km/Myr
export const G = 9.8;
export const RHO_ALPHA_DT = 3300 * 3e-5 * 1300; // kg/m3, density excess of fully cold plate
export const KAPPA = 31.56;               // km^2/Myr (1e-6 m2/s)

/** In-situ density (kg/m3) of the radially averaged Earth at radius r (km), PREM. */
export function premDensity(r) {
  const x = r / R;
  let d;
  if (r < R_ICB) d = 13.0885 - 8.8381 * x * x;
  else if (r < R_CMB) d = 12.5815 - 1.2638 * x - 3.6426 * x * x - 5.5281 * x * x * x;
  else if (r < 5701) d = 7.9565 - 6.4761 * x + 5.5283 * x * x - 3.0807 * x * x * x;
  else if (r < 5771) d = 5.3197 - 1.4836 * x;
  else if (r < 5971) d = 11.2494 - 8.0298 * x;
  else if (r < 6151) d = 7.1089 - 3.8045 * x;
  else d = 2.6910 + 0.6924 * x;            // continued to the surface: crust is added separately
  return d * 1000;
}

/** Density with the effect of pressure (compression and phase changes) removed. */
export function decompressedDensity(r) {
  return r < R_ICB ? 7600 : r < R_CMB ? 7000 : 3300;
}

const TG = [[0, 5700], [1221, 5500], [3480, 4000], [3630, 2750], [5711, 1900], [5961, 1800], [6271, 1610], [6371, 285]];
/** Average temperature (K) at radius r. */
/** How hot a place looks and feels, 0 to 1, from its temperature in K. */
export const heatOf = T => Math.min(1, Math.max(0, (T - 500) / 2300));
export function geotherm(r) {
  for (let i = 1; i < TG.length; i++) if (r <= TG[i][0]) {
    const [r0, t0] = TG[i - 1], [r1, t1] = TG[i];
    return t0 + (t1 - t0) * (r - r0) / (r1 - r0);
  }
  return 285;
}

/** Thermal expansivity relative to its shallow value: hot/cold rock matters less at high pressure. */
export function expansivity(r) {
  const d = Math.max(0, R - r) / (R - R_CMB);
  return 1 - 0.65 * Math.min(1, Math.pow(d, 0.7));
}

// Pressure by integrating rho*g inward, with g from the enclosed mass.
const NP = 1024, P = new Float64Array(NP + 1);
{
  const m = new Float64Array(NP + 1), dr = R / NP;
  for (let i = 1; i <= NP; i++) { const r = (i - 0.5) * dr; m[i] = m[i - 1] + 4 * Math.PI * r * r * dr * 1e9 * premDensity(r); }
  for (let i = NP - 1; i >= 0; i--) {
    const r = (i + 0.5) * dr, g = 6.674e-11 * 0.5 * (m[i] + m[i + 1]) / (r * r * 1e6);
    P[i] = P[i + 1] + premDensity(r) * g * dr * 1000;
  }
}
/** Lithostatic pressure in GPa. */
export function pressure(r) {
  const x = Math.min(NP, Math.max(0, r / R * NP)), i = Math.min(NP - 1, Math.floor(x));
  return (P[i] + (P[i + 1] - P[i]) * (x - i)) / 1e9;
}
export function layerName(depth) {
  return depth < 0.5 ? 'Surface' : depth < LITHO ? 'Lithosphere' : depth < 410 ? 'Upper mantle' : depth < 660 ? 'Transition zone'
    : depth < 2741 ? 'Lower mantle' : depth < 2891 ? "D″ layer" : depth < 5149.5 ? 'Outer core' : 'Inner core';
}
