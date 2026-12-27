import { Renderer, PALETTE } from './render/renderer.js'; import { Camera } from './render/camera.js';
import { R, geotherm, pressure, MS_TO_KMMYR } from './engine/earth.js'; import { Fx } from './fx.js'; import { rotMat, matMul, mulMV, mulTV, norm } from './engine/math.js';
const $ = id => document.getElementById(id), SEC = 1 / (3.15576e7 * 1e6); // one second in Myr
const params = new URLSearchParams(location.search), WARPS = [1, ...Array.from({ length: 8 }, (_, i) => 1e13 * 2 ** i)], MAXW = WARPS.length - 1; // real time, then doublings from 10^13; the last outruns the physics on most machines
const opt = { threshold: 100, decompressed: false, relief: 8, haze: 1, mode: 0, edges: true, flow: true, craft: null, crust: false, fx: null, cabin: false, ship: null, fade: 1, shimmer: matchMedia('(prefers-reduced-motion: reduce)').matches ? .25 : 1 };
const calm = opt.shimmer < 1, fx = new Fx(calm);

// ---- density ruler: slider position <-> density, stretched where the interesting layers are
const SCALES = [
  [[0, 100, 'Everything solid'], [70, 1000], [110, 1100, 'Seawater'], [170, 2600], [225, 2860, 'Continental crust'], [285, 3000, 'Oceanic crust'], [340, 3360], [520, 3700, 'Upper mantle'], [650, 4080, 'Transition zone'], [690, 4380], [840, 5620, 'Lower mantle'], [860, 9850], [930, 12250, 'Outer core'], [1000, 13150, 'Inner core']],
  [[0, 100, 'Everything solid'], [70, 1000], [110, 1100, 'Seawater'], [170, 2600], [225, 2860, 'Continental crust'], [285, 3000, 'Oceanic crust'], [340, 3220, 'Hot plumes'], [520, 3306, 'Ordinary mantle'], [780, 3440, 'Cold slabs'], [830, 6900], [920, 7100, 'Outer core'], [1000, 7700, 'Inner core']]];
const toRho = v => { const S = SCALES[+opt.decompressed]; for (let i = 1; i < S.length; i++) if (v <= S[i][0]) { const [a, x] = S[i - 1], [b, y] = S[i]; return x + (y - x) * (v - a) / (b - a); } return S.at(-1)[1]; };
function setThr(v) { v = Math.max(0, Math.min(1000, v)); $('thr').value = v; opt.threshold = toRho(+v); $('rho').innerHTML = `${Math.round(opt.threshold).toLocaleString('en-US').replace(',', '\u2009')} <small>kg/m³</small>`; for (const b of $('ticks').children) b.classList.toggle('clear', +b.dataset.v > 0 && +v >= +b.dataset.v); }
function buildScale() {
  const S = SCALES[+opt.decompressed]; $('ticks').replaceChildren(...S.filter(s => s[2]).map(s => { const b = document.createElement('button'); b.textContent = s[2]; b.dataset.v = s[0]; b.style.top = s[0] / 10 + '%'; b.onclick = () => setThr(s[0]); return b; }));
  $('scale').style.background = opt.decompressed ? 'linear-gradient(#8fb9d8,#235d86 9%,#8a7a56 16%,#8a7a56 22%,#3a3d42 25%,#ffc35c 30%,#a2381a 42%,#8a2c16 54%,#235e9e 64%,#a9d8f2 78%,#ff8b2e 83%,#ff8b2e 91%,#ffeec4 95%)' : 'linear-gradient(#8fb9d8,#235d86 9%,#8a7a56 16%,#8a7a56 22%,#3a3d42 25%,#3a3d42 29%,#6b2a17 36%,#8f3015 60%,#b5401c 82%,#ff8b2e 86%,#ff9e3e 92%,#ffeec4 97%)'; setThr(+$('thr').value);
}

// ---- time
let warp = +(params.get('warp') ?? 0), paused = false, seg = null, queue = [], frac = 0, elapsedMyr = 0, starved = 0, achieved = 0;
const human = s => { const a = Math.abs(s), f = (v, u) => `${v < 10 ? v.toFixed(2) : v < 100 ? v.toFixed(1) : Math.round(v).toLocaleString('en-US')} ${u}`; return a < 120 ? f(s, 's') : a < 7200 ? f(s / 60, 'minutes') : a < 172800 ? f(s / 3600, 'hours') : a < 3.156e7 ? f(s / 86400, 'days') : a < 3.156e11 ? f(s / 3.15576e7, 'years') : a < 3.156e13 ? f(s / 3.15576e10, 'thousand years') : f(s / 3.15576e13, 'million years'); };
const dist = km => { const m = Math.abs(km) * 1000; return m < 1e-6 ? `${(m * 1e9).toFixed(1)} nm` : m < 1e-3 ? `${(m * 1e6).toFixed(1)} µm` : m < 1e-2 ? `${(m * 1e3).toFixed(2)} mm` : m < 1 ? `${(m * 100).toFixed(1)} cm` : m < 1000 ? `${m.toFixed(1)} m` : `${(m / 1000).toFixed(m < 1e5 ? 1 : 0)} km`; };
const warpName = v => { if (v === 1) return '×1'; const e = Math.floor(Math.log10(v) + 1e-9), m = +(v / 10 ** e).toFixed(2); return `×${m === 1 ? '' : m + '·'}10<sup>${e}</sup>`; };
// Each level uses the shortest physics step that can keep up.
function setWarp(n) { warp = Math.max(0, Math.min(MAXW, n)); const v = WARPS[warp]; worker.postMessage({ type: 'dt', dt: v > 5e14 ? 2 : v > 2e14 ? 1 : .5 }); [...$('notches').children].forEach((b, i) => { b.classList.toggle('on', i <= warp); b.setAttribute('aria-pressed', i === warp); }); $('wv').innerHTML = warpName(v); showRate(); }
function showRate() { $('rate').textContent = paused ? 'Paused' : starved > .5 ? `Physics at full speed: 1 s = ${human(achieved / SEC)}` : warp === 0 ? 'Real time' : `1 s = ${human(WARPS[warp])}`; }
function setPaused(p) { paused = p; $('pause').textContent = p ? '▶' : '❚❚'; $('pause').setAttribute('aria-label', p ? 'Resume' : 'Pause'); showRate(); }
for (let i = 0; i <= MAXW; i++) { const b = document.createElement('button'); b.title = i ? `1 s = ${human(WARPS[i])}` : 'Real time'; b.setAttribute('aria-label', b.title); b.onclick = () => setWarp(i); $('notches').append(b); }

// ---- engine
const worker = new Worker(new URL('./engine/worker.js', import.meta.url), { type: 'module' }); worker.onerror = e => fail(`The engine stopped: ${e.message || 'could not start'}. Reload the page to restart it.`);
function fail(t) { $('cover').classList.remove('off'); $('msg').textContent = t; $('prog').hidden = true; }
let ren, cam = new Camera(), ready = false; try { ren = new Renderer($('view')); } catch (e) { fail(e.message); throw e; }
worker.onmessage = ({ data: d }) => {
  if (d.type === 'progress') { $('prog').value = d.f; $('msg').textContent = `Evolving a new planet: ${Math.round(d.f * 160)} of 160 million years`; }
  if (d.type === 'ready') { queue = []; seg = null; frac = 0; elapsedMyr = 0; dropCraft(false); }
  if (d.type === 'segment') { queue.push(d); if (!seg) next(); }
};
function next() { if (!queue.length) return false; const old = seg?.tex.map(t => t.data.buffer) ?? []; seg = queue.shift(); worker.postMessage({ type: 'shown', n: seg.n, used: old }, old); ren.setSegment(seg); if (seg.crust) ren.setCrust(seg.crust); stats(); for (const e of seg.events) if (seg.n > 0) say(e.text); if (!ready) { ready = true; $('cover').classList.add('off'); if (params.has('drop')) autoAnchor(); } return true; }
function say(t) { const d = document.createElement('div'); d.textContent = t; $('log').append(d); setTimeout(() => d.remove(), 9000); while ($('log').children.length > 3) $('log').firstChild.remove(); }

// ---- places on plates
const plateNow = p => { const t = frac; return matMul(rotMat(p.w[0] * t, p.w[1] * t, p.w[2] * t), p.R); };
function sample(p, m) { // same mapping as the plate raster
  const t = seg.tex.find(t => t.id === p.id); if (!t) return null; const [x, y, z] = m, a = Math.abs(x), b = Math.abs(y), c = Math.abs(z); let f, u, v;
  if (a >= b && a >= c) { if (x > 0) { f = 0; u = y / x; v = z / x; } else { f = 1; u = y / x; v = -z / x; } } else if (b >= c) { if (y > 0) { f = 2; u = -x / y; v = z / y; } else { f = 3; u = -x / y; v = -z / y; } } else if (z > 0) { f = 4; u = y / z; v = -x / z; } else { f = 5; u = -y / z; v = -x / z; }
  const w = Math.round(Math.sqrt(t.data.length / 24)), n = w - 2, q = s => Math.min(n - 1, Math.floor((Math.atan(s) * 4 / Math.PI * .5 + .5) * n)) + 1, o = 4 * ((f * w + q(v)) * w + q(u)), D = t.data; return { cov: D[o], age: D[o + 1], h: D[o + 2], thick: D[o + 3] };
}
function plateAt(d) { let best = null, k = -1; for (const p of seg.plates) { const m = mulTV(plateNow(p), d), s = sample(p, m); if (!s || s.cov < .5) continue; const key = (s.thick > 22 ? 1000 : 0) - s.age + 500; if (key > k) { k = key; best = { p, m, s }; } } return best; }
function hitPlanet(ev) { const r = $('view').getBoundingClientRect(), a = r.width / r.height, d = cam.ray((ev.clientX - r.left) / r.width * 2 - 1, 1 - (ev.clientY - r.top) / r.height * 2, a), o = cam.pos, b = o[0] * d[0] + o[1] * d[1] + o[2] * d[2], c = o[0] ** 2 + o[1] ** 2 + o[2] ** 2 - 1, h = b * b - c; if (h < 0) return null; const t = -b - Math.sqrt(h); return t > 0 ? norm(o.map((v, i) => v + t * d[i])) : null; }

// ---- craft
let craft = null, token = 0, picking = false; const trail = new Float32Array(3 * 4000);
function anchor(plate, m) { token++; craft = { plate, m, token, moved: 0, since: elapsedMyr, hist: [], tn: 0, pos: null }; worker.postMessage({ type: 'anchor', plate, m, depth: 0, token }); $('nocraft').hidden = true; $('hascraft').hidden = false; setPick(false); if (paused) drawTrack(); }
function dropCraft(tell = true) { craft = null; opt.craft = null; board(false); setFollow(false); ren.setTrail(trail, 0); if (tell) worker.postMessage({ type: 'release', token: ++token }); $('nocraft').hidden = false; $('hascraft').hidden = true; }
function autoAnchor() { const s = seg?.sites[0]; if (!s) return say('No active trench right now. Let time run and try again.'); anchor(s.plate, s.m); const p = seg.plates.find(p => p.id === s.plate); cam.lookAt(mulMV(plateNow(p), s.m)); say(`Anchored on ${p.name}, closing at ${(s.conv / 10).toFixed(1)} cm/yr. Speed up time to ride it down.`); }
function setPick(v) { picking = v; $('pick').setAttribute('aria-pressed', v); $('pick').textContent = v ? 'Click the planet' : 'Choose a spot'; $('view').classList.toggle('pick', v); }
function updateCraft(dMyr) {
  if (!craft) return; const known = seg.token === craft.token && seg.craft0, a = known ? seg.craft0 : null, f = frac / seg.dt; let r;
  if (!a || a.mode === 'anchored') { // rigidly carried: exact at any speed, down to nanometres
    const id = a ? a.plate : craft.plate, p = seg.plates.find(p => p.id === id); if (!p) return; const m = a ? a.m : craft.m, depth = a ? a.depth : 0, w = mulMV(plateNow(p), m), pos = w.map(v => v * (R - depth)), vel = [p.w[1] * pos[2] - p.w[2] * pos[1], p.w[2] * pos[0] - p.w[0] * pos[2], p.w[0] * pos[1] - p.w[1] * pos[0]]; const s = sample(p, m);
    r = { mode: 'anchored', depth, pos, vel, T: a ? a.T : 285, P: a ? a.P : 0, rho: s ? (depth < 1 ? (s.thick > 22 ? 2750 : 2930) : a?.rho) : 2930, where: `${p.name} plate, ${s && s.thick > 22 ? 'continent' : `sea floor ${Math.round(s?.age ?? 0)} Myr old`}`, h: s && depth < 1 ? s.h : 0 };
  } else { const b = seg.craft1, l = (x, y) => x + (y - x) * f, d = l(a.depth, b.depth), pos = norm(a.pos.map((v, i) => l(v, b.pos[i]))).map(v => v * (R - d)); const nm = i => seg.plates.find(p => p.id === i)?.name;
    r = { mode: a.mode, depth: d, pos, vel: a.vel.map((v, i) => l(v, b.vel[i])), T: l(a.T, b.T), P: l(a.P, b.P), rho: l(a.rho, b.rho), where: a.mode === 'subducting' && nm(a.sub) ? `${nm(a.sub)} slab under ${nm(a.over)}, ${a.layer.toLowerCase()}` : a.layer, h: 0 }; }
  r.flow = known && a.mode !== 'anchored' ? a.flow : r.vel; const speed = Math.hypot(...r.vel), rr = Math.hypot(...r.pos), up = (r.vel[0] * r.pos[0] + r.vel[1] * r.pos[1] + r.vel[2] * r.pos[2]) / rr; craft.moved += speed * dMyr; Object.assign(craft, r, { speed, up }); opt.craft = r.pos.map(v => v / rr * (rr + (r.depth < 1 ? Math.max(0, r.h) * opt.relief : 0)));
  const n = craft.tn, L = 3 * (n - 1); if (!n || Math.hypot(trail[L] - r.pos[0], trail[L + 1] - r.pos[1], trail[L + 2] - r.pos[2]) > 18) { if (n >= 4000) { trail.copyWithin(0, 3); craft.tn--; } trail.set(r.pos, 3 * craft.tn++); ren.setTrail(trail, craft.tn); }
  const t = elapsedMyr - craft.since, H = craft.hist; if (!H.length || t - H.at(-1)[0] > Math.max(.2, t / 400)) H.push([t, r.depth]); if (following) cam.follow = opt.craft;
}
const LABEL = { anchored: 'Anchored to plate', subducting: 'Subducting', mantle: 'Adrift in the mantle' };
function craftPanel() {
  if (!craft?.pos) return; const c = craft; $('cstate').textContent = c.mode === 'anchored' && c.depth > 5 ? 'Frozen into plate' : LABEL[c.mode]; $('cwhere').textContent = c.where; $('cdepth').textContent = c.depth < 1 ? 'Surface' : dist(c.depth); $('cspeed').textContent = `${(c.speed / 10).toFixed(1)} cm/yr`; const s = -c.up / 10; $('csink').textContent = Math.abs(s) < .05 ? 'Level' : s > 0 ? `${s.toFixed(1)} cm/yr` : `Rising ${(-s).toFixed(1)} cm/yr`;
  $('cdist').textContent = dist(c.moved); $('ctemp').textContent = `${Math.round(c.T - 273).toLocaleString('en-US')} °C`; $('cpres').textContent = c.P < .1 ? 'Under 0.1 GPa' : `${c.P.toFixed(1)} GPa`; $('crho').textContent = `${Math.round(c.rho ?? 2930)} kg/m³`; drawTrack();
}
function drawTrack() { // depth against time
  const g = $('track').getContext('2d'), W = 560, H = 230, x0 = 78, y0 = 18, h = H - 66, h_ = craft.hist, tm = Math.max(5, elapsedMyr - craft.since), D = 2891; g.clearRect(0, 0, W, H); g.font = '28px "Ubuntu Sans",system-ui,sans-serif'; g.textBaseline = 'middle';
  for (const [d, t] of [[0, '0'], [660, '660'], [2891, '2891']]) { const y = y0 + d / D * h; g.strokeStyle = '#ffffff30'; g.lineWidth = 2; g.beginPath(); g.moveTo(x0, y); g.lineTo(W, y); g.stroke(); g.fillStyle = '#a49e93'; g.textAlign = 'right'; g.fillText(t, x0 - 8, y); }
  g.textAlign = 'left'; g.fillText('Depth, km', x0, H - 12); g.textAlign = 'right'; g.fillText(`${tm.toFixed(0)} Myr`, W, H - 12); g.strokeStyle = '#ff7a3c'; g.lineWidth = 4; g.beginPath(); for (const [t, d] of h_) g.lineTo(x0 + t / tm * (W - x0 - 6), y0 + d / D * h); g.lineTo(x0 + (elapsedMyr - craft.since) / tm * (W - x0 - 6), y0 + (craft.depth || 0) / D * h); g.stroke();
}
function stats() { const s = seg.stats; $('stats').textContent = `${s.plates} plates, average ${s.meanSpeed.toFixed(1)} cm/yr, fastest ${s.maxSpeed.toFixed(1)}\n${s.subduction.toFixed(1)} km² of sea floor subducted per year\n${fps.toFixed(0)} fps`; }

// ---- input
const view = $('view'); let down = null; const pts = new Map(); let pinch = 0;
view.onpointerdown = e => { view.setPointerCapture(e.pointerId); pts.set(e.pointerId, e); down = { x: e.clientX, y: e.clientY, moved: 0 }; view.classList.add('drag'); };
view.onpointermove = e => { if (!pts.has(e.pointerId)) return hover(e); const p = pts.get(e.pointerId); if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (pinch) cam.zoom(pinch / d); pinch = d; } else { cam.drag(e.clientX - p.clientX, e.clientY - p.clientY); down.moved += Math.abs(e.clientX - p.clientX) + Math.abs(e.clientY - p.clientY); } pts.set(e.pointerId, e); };
view.onpointerup = view.onpointercancel = e => { pts.delete(e.pointerId); pinch = 0; view.classList.remove('drag'); if (picking && down && down.moved < 5 && seg) { const d = hitPlanet(e), a = d && plateAt(d); if (a) anchor(a.p.id, a.m); } };
view.addEventListener('webglcontextlost', () => fail('The graphics driver reset. Reload the page to continue. If it keeps happening, turn off the Vulkan flag in chrome://flags.'));
view.addEventListener('wheel', e => { e.preventDefault(); cam.zoom(Math.exp(Math.sign(e.deltaY) * Math.min(120, Math.abs(e.deltaY)) * .0012)); }, { passive: false }); view.onpointerleave = () => $('hover').hidden = true;
function hover(e) { const show = seg && (picking || opt.mode > 0), d = show && hitPlanet(e), a = d && plateAt(d); $('hover').hidden = !a; if (!a) return; const v = Math.hypot(a.p.w[1] * d[2] - a.p.w[2] * d[1], a.p.w[2] * d[0] - a.p.w[0] * d[2], a.p.w[0] * d[1] - a.p.w[1] * d[0]) * R / 10; $('hover').textContent = `${a.p.name} plate, ${v.toFixed(1)} cm/yr\n${a.s.thick > 22 ? 'Continent' : `Sea floor, ${Math.round(a.s.age)} Myr old`}`; $('hover').style.left = Math.min(innerWidth - 190, e.clientX + 14) + 'px'; $('hover').style.top = e.clientY + 14 + 'px'; }
$('thr').oninput = e => setThr(+e.target.value); for (const r of document.querySelectorAll('[name=basis]')) r.onchange = () => { opt.decompressed = r.value === '1' && r.checked; buildScale(); };
$('slower').onclick = () => setWarp(warp - 1); $('faster').onclick = () => setWarp(warp + 1); $('pause').onclick = () => setPaused(!paused); $('auto').onclick = autoAnchor; $('pick').onclick = () => setPick(!picking); $('release').onclick = () => dropCraft();
function setCrust(on) { // only the sheet: the density slider belongs to the player
  if (on === opt.crust) return; opt.crust = on; $('sink').checked = on; worker.postMessage({ type: 'crust', on: on || opt.cabin });
  if (on && !opt.cabin && opt.threshold < 3000) say('Sinking crust is on. Raise the density slider to see it inside the planet.');
}
let following = false; const showView = () => { $('follow').setAttribute('aria-pressed', following && !opt.cabin); $('board').setAttribute('aria-pressed', opt.cabin); };
function board(on) { on = on && !!craft?.pos; if (on === opt.cabin) return; opt.cabin = on; opt.fade = 0; document.body.classList.toggle('aboard', on); showView(); $('cabinhud').hidden = !on; cam.cabin = on ? craft.pos : null;  if (on) cam.face(craft.vel); worker.postMessage({ type: 'crust', on: on || opt.crust }); }
const incand = T => { const s = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, m = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), t = Math.min(1, Math.max(0, (T - 700) / 3300)); return m(m(m([.05, .006, .002], [.62, .10, .015], s(0, .18, t)), [1, .40, .07], s(.14, .42, t)), [1, .80, .42], s(.42, 1, t)); }; // same ramp as the shader
const drift = [0, 0, 0]; let shake = 0;
function shipState(dt, dMyr) { // what the ship feels: heat, pressure, light through the windows, rock streaming past
  if (!craft?.pos) { opt.ship = null; return; } const d = craft.depth, T = d < 3 ? 285 : geotherm(R - d), k = Math.min(1, Math.max(0, (d - 3) / 45)), mix = (a, b) => a.map((v, i) => v + (b[i] - v) * k), L = Math.hypot(...craft.vel) || 1;
  const cold = Math.min(1, Math.max(0, (T - craft.T) / 900)), rel = craft.vel.map((v, i) => (v - craft.flow[i]) * dMyr), m = Math.hypot(...rel), cap = Math.min(1, 5 / Math.max(m, 1e-9)); for (let i = 0; i < 3; i++) { rel[i] *= cap; drift[i] = (drift[i] - rel[i]) % 4200; }
  if (fx.shake && !calm) { const q = fx.shake, far = Math.hypot(...q.p.map((v, i) => v - craft.pos[i])); if (far < 1500) shake = Math.max(shake, (1 - far / 1500) * (.3 + .7 * q.s)); } shake *= Math.exp(-dt * 2.2);
  const P = pressure(R - Math.max(0, d)); opt.ship = { depth: d, heat: Math.min(1, Math.max(0, (T - 500) / 2300)), press: Math.min(1, P / 136), side: mix([.62, .80, 1], incand(T + 250 - 350 * cold)), down: mix([.10, .20, .28], incand(T + 300 - 450 * cold)), mote: incand(T + 1500), off: drift, rel: rel.map(v => v * 2.2), dir: craft.vel.map(v => v / L), shake: calm ? 0 : shake * .35 };
  if (opt.cabin && tick % 6 === 0) $('cabinhud').firstChild.textContent = d < 3 ? 'Riding the surface' : `${Math.round(d).toLocaleString('en-US')} km down, ${Math.round(T - 273).toLocaleString('en-US')} °C outside, ${(Math.round(P * 9869 / 1000) * 1000).toLocaleString('en-US')} atmospheres`;
}
$('board').onclick = () => board(!opt.cabin); $('leave').onclick = () => board(false); $('sink').onchange = e => setCrust(e.target.checked); $('fx').onchange = e => opt.showFx = e.target.checked; opt.showFx = true;
function setFollow(on) { following = on && !!craft; cam.follow = following ? opt.craft : null; showView(); }
// From inside the ship, Follow always means step out and follow.
function toggleFollow() { if (!craft) return; const on = opt.cabin || !following; board(false); setFollow(on); } $('follow').onclick = toggleFollow;
$('mode').onchange = e => opt.mode = +e.target.value; $('edges').onchange = e => opt.edges = e.target.checked; $('flow').onchange = e => opt.flow = e.target.checked; $('haze').oninput = e => opt.haze = +e.target.value; $('relief').oninput = e => { opt.relief = +e.target.value; $('reliefv').textContent = e.target.value; };
$('new').onclick = () => { ready = false; seg = null; queue = []; $('cover').classList.remove('off'); $('msg').textContent = 'Evolving a new planet'; $('prog').value = 0; worker.postMessage({ type: 'new', seed: (Math.random() * 1e6) | 0 }); };
addEventListener('keydown', e => { if (e.ctrlKey || e.metaKey || e.altKey || /SELECT/.test(e.target.tagName)) return; const k = e.key; if (k === '.') setWarp(warp + 1); else if (k === ',') setWarp(warp - 1); else if (k === ' ' && e.target.tagName !== 'BUTTON' && e.target.tagName !== 'INPUT') { e.preventDefault(); setPaused(!paused); } else if (k === 'f') toggleFollow(); else if (k === 'c') board(!opt.cabin); else if (k === 'x') setCrust(!opt.crust); else if (k === ']') setThr(+$('thr').value + 10); else if (k === '[') setThr(+$('thr').value - 10); else if (k === 'Escape') { setPick(false); board(false); } });

// ---- frame loop
let last = performance.now(), fps = 60, tick = 0;
function frame(now) {
  requestAnimationFrame(frame); const dt = Math.min(.1, (now - last) / 1000); last = now; if (dt > 0) fps += (1 / dt - fps) * .05; if (!seg) return;
  let adv = 0; if (!paused) { let want = dt * WARPS[warp] * SEC; adv = want; frac += want; while (frac >= seg.dt) { const over = frac - seg.dt; if (next()) frac = over; else { adv -= over; frac = seg.dt; break; } } if (adv < 0) adv = 0; elapsedMyr += adv; const lim = adv < want * .97 && warp > 0; starved += ((lim ? 1 : 0) - starved) * .03; achieved += (adv / Math.max(dt, .001) - achieved) * .03; }
  updateCraft(adv); fx.update(dt, seg, plateNow, !paused, warp === 0); shipState(dt, adv); opt.fx = opt.showFx ? fx : null; opt.fade = Math.min(1, opt.fade + dt * 2.5); if (opt.cabin) cam.cabin = craft.depth < 3 ? opt.craft : craft.pos; ren.resize(innerWidth, innerHeight); cam.update(dt, innerWidth / innerHeight);
  ren.draw(frac / seg.dt, cam, opt.cabin ? { ...opt, crust: opt.crust || craft.depth > 3, threshold: craft.depth < 3 ? 100 : 9000, decompressed: false } : opt); fx.shake = null;
  if (++tick % 6 === 0) { $('elapsed').textContent = human(elapsedMyr / SEC); craftPanel(); showRate(); if (tick % 60 === 0) { stats(); adapt(); } }
}
function adapt() { if (fps < 28 && ren.scale > .4 && document.visibilityState === 'visible') ren.scale *= .85; } // hold interactive rates on slower GPUs
buildScale(); if (params.has('basis')) { opt.decompressed = params.get('basis') === '1'; document.querySelector(`[name=basis][value="${+opt.decompressed}"]`).checked = true; buildScale(); } if (params.has('thr')) setThr(+params.get('thr')); if (params.has('mode')) $('mode').value = opt.mode = +params.get('mode'); setWarp(warp);
window.slide = { board, setCrust, fx, opt, cam, ren, setThr, setWarp, setPaused, anchor, autoAnchor, toggleFollow, get state() { return { fps, craft, elapsedMyr, seg, queue: queue.length, gpu: ren.gpu, glError: ren.gl.getError() }; } };
worker.postMessage({ type: 'load' }); requestAnimationFrame(frame);
if (ren.software) say('Running without graphics acceleration: expect low frame rates.');
