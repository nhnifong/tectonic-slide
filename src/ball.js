// The navigation ball: the ship's horizon, compass and heading, seen from wherever the camera is.
// Dragging works in the picture: pull towards a place on the screen and the ship turns that way.
import { norm, cross } from './engine/math.js';
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], BLUE = '#7fd6ff', SHIP = '#c4ff7a', ROCK = '#ffb070';
export class Ball {
  constructor(canvas) { this.c = canvas; this.g = canvas.getContext('2d'); this.below = false; this.tilt = 1; this.view = null; }
  /** Local axes: east, north, up at the ship, and right / ahead as the camera sees them. */
  frame(pos, cam) {
    const u = norm(pos), e = norm(cross(Math.abs(u[2]) < .95 ? [0, 0, 1] : [1, 0, 0], u)), n = cross(u, e), s = -dot(cam.fwd, u), k = dot(cam.right, u), rt = norm(cam.right.map((v, i) => v - k * u[i])), ah = cross(u, rt);
    if (s < -.25) this.below = true; else if (s > -.05) this.below = false; // seen from underneath, ahead points down the screen
    const goal = this.below ? Math.min(-.5, s) : Math.max(.5, s); this.tilt += (goal - this.tilt) * .25; this.goal = goal; this.view = { u, e, n, rt, ah };
  }
  /** Compass heading (rad, clockwise from north) for a direction on the screen, x right and y up; null if too short to tell. */
  heading(x, y) { const v = this.view; if (!v || Math.hypot(x, y) < .08) return null; const b = y / this.goal, d = v.rt.map((q, i) => q * x + v.ah[i] * b); return Math.atan2(dot(d, v.e), dot(d, v.n)); }
  draw(heading, vel, rock) {
    const { g, c, view: v, tilt: s } = this; if (!v) return; const W = c.width, m = W / 2, r = W * .44, k = Math.sqrt(Math.max(0, 1 - s * s)), px = W / 200;
    const at = d => { const a = dot(d, v.rt), b = dot(d, v.ah), h = dot(d, v.u); return [m + a * r, m - (b * s + h * k) * r, h * s - b * k]; }, way = (az, h = 0) => { const q = Math.sqrt(1 - h * h); return v.e.map((x, i) => (x * Math.sin(az) + v.n[i] * Math.cos(az)) * q + v.u[i] * h); };
    g.clearRect(0, 0, W, W); g.lineCap = 'round'; g.beginPath(); g.arc(m, m, r, 0, 7); g.fillStyle = '#7d3b1bee'; g.fill();
    g.beginPath(); g.arc(m, m, r, Math.PI, 0); g.ellipse(m, m, r, Math.abs(s) * r, 0, 0, Math.PI, s < 0); g.fillStyle = '#2a5f86ee'; g.fill(); // upper half
    const curve = (f, col, w) => { g.strokeStyle = col; g.lineWidth = w * px; g.beginPath(); let on = false; for (let i = 0; i <= 72; i++) { const p = at(f(i / 72)); if (p[2] < 0) on = false; else { on ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); on = true; } } g.stroke(); };
    for (const h of [-.5, .5]) curve(t => way(t * 2 * Math.PI, h), '#ffffff38', 1); for (let i = 0; i < 8; i++) curve(t => way(i * Math.PI / 4, -.985 + 1.97 * t), '#ffffff2c', 1); curve(t => way(t * 2 * Math.PI), '#ffffffd0', 1.6);
    const G = g.createRadialGradient(m - r * .3, m - r * .4, r * .1, m, m, r); G.addColorStop(0, '#ffffff26'); G.addColorStop(.6, '#00000000'); G.addColorStop(1, '#00000090'); g.beginPath(); g.arc(m, m, r, 0, 7); g.fillStyle = G; g.fill(); g.strokeStyle = '#d8d2c6b0'; g.lineWidth = 2 * px; g.stroke();
    g.font = `600 ${13 * px}px "Ubuntu Sans",system-ui,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; ['N', 'E', 'S', 'W'].forEach((t, i) => { const p = at(way(i * Math.PI / 2, .34 * Math.sign(s))); g.fillStyle = p[2] > 0 ? '#fff' : '#ffffff60'; g.fillText(t, m + (p[0] - m) * .92, m + (p[1] - m) * .92); });
    const mark = (d, col, shape) => { const l = Math.hypot(...d); if (l < 1e-9) return; const p = at(d.map(x => x / l)); g.globalAlpha = p[2] < 0 ? .4 : 1; for (const [c1, w] of [['#000000a0', 5], [col, 2.4]]) { g.strokeStyle = c1; g.lineWidth = w * px; g.beginPath(); shape(p[0], p[1], 7 * px); g.stroke(); } g.globalAlpha = 1; };
    if (rock) mark(rock, ROCK, (x, y, q) => { g.moveTo(x, y - q); g.lineTo(x + q, y); g.lineTo(x, y + q); g.lineTo(x - q, y); g.closePath(); });
    if (vel) mark(vel, SHIP, (x, y, q) => { g.arc(x, y, q * .75, 0, 7); g.moveTo(x, y - q * .75); g.lineTo(x, y - q * 1.6); g.moveTo(x + q * .75, y); g.lineTo(x + q * 1.6, y); g.moveTo(x - q * .75, y); g.lineTo(x - q * 1.6, y); });
    const p = at(way(heading)), dx = p[0] - m, dy = p[1] - m, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l; g.beginPath(); g.moveTo(m, m); g.lineTo(p[0] - ux * 8 * px, p[1] - uy * 8 * px); g.strokeStyle = '#000000a0'; g.lineWidth = 7 * px; g.stroke(); g.strokeStyle = BLUE; g.lineWidth = 3.6 * px; g.stroke();
    g.beginPath(); g.moveTo(p[0] + ux * 5 * px, p[1] + uy * 5 * px); g.lineTo(p[0] - ux * 12 * px - uy * 9 * px, p[1] - uy * 12 * px + ux * 9 * px); g.lineTo(p[0] - ux * 12 * px + uy * 9 * px, p[1] - uy * 12 * px - ux * 9 * px); g.closePath(); g.fillStyle = BLUE; g.fill(); g.strokeStyle = '#000000a0'; g.lineWidth = 1.5 * px; g.stroke();
  }
}
