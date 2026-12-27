// Builds data/start.bin: a planet whose slabs, plumes and plates have already evolved together.
import { writeFileSync } from 'node:fs'; import { Engine, FRICTION } from '../src/engine/engine.js';
const seed = +(process.argv[2] || 7), myr = +(process.argv[3] || 260), quiet = process.argv.includes('--dry'); const t0 = Date.now();
if (process.env.FR) Object.assign(FRICTION, JSON.parse(process.env.FR)); // tuning runs
const e = new Engine({ seed }).generate(); let next = 0;
e.spinup(myr, 60, () => { if (e.time >= next) { next += 20; const s = e.summary(); console.log(`${e.time.toFixed(0).padStart(4)} Myr  plates ${s.plates}  mean ${s.meanSpeed.toFixed(1)} max ${s.maxSpeed.toFixed(1)} cm/yr  mantle vr ${s.mantleRms.toFixed(2)}  land-crust ${(100 * s.continents).toFixed(0)}%  subduct ${s.subduction.toFixed(2)} km2/yr  tracers ${s.tracers}  ${(Date.now() - t0) / 1000 | 0}s`); } });
for (const v of e.events) console.log('  ', v.t.toFixed(0), v.text);
if (!quiet) { e.events = []; const b = e.serialize(); writeFileSync(new URL('../data/start.bin', import.meta.url), b); console.log('data/start.bin', (b.length / 1e6).toFixed(1), 'MB'); }
