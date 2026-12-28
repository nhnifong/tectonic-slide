// Runs the engine off the main thread and stays a little ahead of the clock the player sees.
import { Engine } from './engine.js'; import { Pool } from './pool.js'; import { crustTopology, crustMotion, turns } from './crustmesh.js'; import { Hazards } from './hazards.js'; import { Doors } from './doors.js'; import { mulTV } from './math.js';
const shared = self.crossOriginIsolated === true, THREADS = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) >> 1)); let hazards = new Hazards(), doors = new Doors(), helm = { ballast: 0, heading: 0 }, wantCrust = false, step = .5, stats = null; const spare = [], tick = new MessageChannel(); tick.port1.start();
let e = null, shown = 0, pumping = false, anchor = null, token = 0, made = 0; const LEAD = 2;
onmessage = async ({ data: d }) => {
  if (d.type === 'load') { const b = await (await fetch(new URL('../../data/start.bin', import.meta.url))).arrayBuffer(); await begin(Engine.deserialize(b, { shared }), 5); }
  if (d.type === 'new') { stop(); const g = new Engine({ seed: d.seed, shared }).generate(12); let last = 0; g.spinup(d.myr || 160, 60, f => { if (f - last > .01) { last = f; postMessage({ type: 'progress', f }); } }); await begin(g, d.seed); }
  if (d.type === 'helm') { helm = d; if (e) { e.ballast = d.ballast; e.heading = d.heading; } }
  if (d.type === 'crust') { wantCrust = d.on; }
  if (d.type === 'dt') { step = d.dt; }
  if (d.type === 'shown') { shown = d.n; if (d.used && spare.length < 40) spare.push(...d.used); pump(); }
  if (d.type === 'anchor') { anchor = d; }
  if (d.type === 'release') { anchor = null; token = d.token; if (e) e.craft = null; }
  if (d.type === 'save' && e) { const b = e.serialize(); postMessage({ type: 'saved', b }, [b.buffer]); }
};
function stop() { e?.pool?.close(); e = null; }
async function begin(g, seed) {
  if (shared && THREADS > 1) try { g.pool = await Pool.create(g, THREADS); } catch { g.pool = null; } // still works on one thread
  e = g; hazards = new Hazards(); doors = new Doors(seed); e.ballast = helm.ballast; e.heading = helm.heading; e.events = []; e.craft = null; anchor = null; made = shown = 0; postMessage({ type: 'ready' }); pump();
}
async function pump() {
  if (pumping) return; pumping = true;
  while (e && made < shown + LEAD) { try { segment(); } catch (x) { console.error(x); postMessage({ type: 'failed', text: x.message }); stop(); break; } await new Promise(r => { tick.port1.onmessage = r; tick.port2.postMessage(0); }); } // yield so orders get in between steps
  pumping = false;
}
/** One segment: the state at t0 plus everything needed to play it smoothly to t0 + dt. */
function segment() {
  const c0 = performance.now(); e.dt = step; e.prepare();
  if (!e.contacts.length) e.resolve(0);
  doors.update(e, e.dt);
  if (anchor) {
    if (anchor.w && !e.plates[anchor.plate]?.alive) { const p = e.plates[e.owner[e.grid.index(...anchor.w)]]; anchor.plate = p.id; anchor.m = mulTV(p.R, anchor.w); } // its plate merged with another while the order was on its way
    e.anchorCraft(anchor.plate, anchor.m, anchor.depth || 0); token = anchor.token; anchor = null; }
  if (e.craft) e.updateCraft(0);
  const plates = e.plates.filter(p => p.alive).map(p => ({ id: p.id, name: p.name, R: p.R.slice(), w: p.w.slice(), area: p.count / e.grid.cells }));
  const s = { type: 'segment', n: made++, t0: e.time, dt: e.dt, plates, sites: e.trenchSites(), craft0: e.craftReport(), token, tex: [], doors: doors.pack(), fore: e.forecast() }; if (s.craft0 && s.craft0.mode !== 'anchored' && s.craft0.mode !== 'core') s.shell = e.shell(Math.hypot(...s.craft0.pos));
  if (e.pool) s.tex = e.pool.textures(spare); else for (const p of e.plates) if (p.alive) s.tex.push({ id: p.id, data: e.plateTexture(p) });
  s.volcanoes = hazards.update(e, e.dt); s.quakes = hazards.quakes(e);
  const mesh = wantCrust || step <= .5 ? crustTopology(e) : null, turn = mesh && turns(e); // at the calmer speeds it is always ready to switch on
  const { seg, mk, crust1 } = e.step(true); if (mesh) s.crust = crustMotion(mesh, crust1, turn); s.tracers = seg; s.markers = mk; s.craft1 = e.craftReport(); s.stats = stats = step > .5 && stats && s.n % 4 ? stats : e.summary(); s.events = e.events.splice(0); s.ms = performance.now() - c0;
  postMessage(s, [seg.buffer, mk.buffer, s.volcanoes.buffer, s.quakes.buffer, ...(s.shell ? [s.shell.data.buffer] : []), ...(s.crust ? [s.crust.verts.buffer, s.crust.idx.buffer] : []), ...s.tex.map(t => t.data.buffer)]);
}
