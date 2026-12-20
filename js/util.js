// Small helpers shared by every module.
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const now = () => performance.now();

export const store = {
  get(k, d) { try { const v = localStorage.getItem('foton.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('foton.' + k, JSON.stringify(v)); } catch {} }
};

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

let toastT = 0;
export function toast(msg, ms = 2200) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms);
}

export function modal(html) {
  const m = $('#modal'); $('#modal-card').innerHTML = html + '<p style="margin:18px 0 0"><button class="btn ghost" id="modal-x" style="width:100%">Zatvori</button></p>';
  m.classList.add('on');
  return new Promise(res => {
    const close = () => { m.classList.remove('on'); res(); };
    $('#modal-x').onclick = close;
    m.onclick = e => { if (e.target === m) close(); };
  });
}

export function loading(on, title = 'Učitavam…', frac = 0, msg = '') {
  $('#loading').classList.toggle('on', on);
  $('#load-title').textContent = title;
  $('#load-bar').style.width = Math.round(frac * 100) + '%';
  $('#load-msg').textContent = msg;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const randCode = () => Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
export const randId = () => Math.random().toString(36).slice(2, 10);

export function fmtTime(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

// ---- colour maths: sRGB -> CIE Lab, and a distance that cares less about brightness ----
const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const fLab = t => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
export function rgb2lab(r, g, b) {
  const R = lin(r), G = lin(g), B = lin(b);
  const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const Y = (R * 0.2126 + G * 0.7152 + B * 0.0722);
  const Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const fx = fLab(X), fy = fLab(Y), fz = fLab(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
export function lab2rgb(L, a, b) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const inv = t => t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787;
  const X = inv(fx) * 0.95047, Y = inv(fy), Z = inv(fz) * 1.08883;
  let R = X * 3.2406 + Y * -1.5372 + Z * -0.4986, G = X * -0.9689 + Y * 1.8758 + Z * 0.0415, B = X * 0.0557 + Y * -0.204 + Z * 1.057;
  const g = c => Math.round(clamp(c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055, 0, 1) * 255);
  return [g(R), g(G), g(B)];
}
export const labCss = lab => lab ? 'rgb(' + lab2rgb(...lab).join(',') + ')' : '';
// Lightness counts half: phones expose the same shirt brighter or darker, the hue stays.
export const labDist = (p, q) => Math.hypot((p[0] - q[0]) * 0.5, p[1] - q[1], p[2] - q[2]);

export function colorName(lab) {
  if (!lab) return 'nepoznato';
  const [L, a, b] = lab, C = Math.hypot(a, b);
  let h = Math.atan2(b, a) * 180 / Math.PI; if (h < 0) h += 360;
  if (L < 22) return C > 14 ? 'tamno ' + hueName(h) : 'crna';
  if (C < 10) return L > 80 ? 'bijela' : L > 45 ? 'siva' : 'tamnosiva';
  if (h > 52 && h < 95 && L < 50) return 'smeđa';
  return (L < 40 ? 'tamno' : L > 75 ? 'svijetlo' : '') + hueName(h);
}
function hueName(h) {
  // Lab hue angles: red ≈ 40°, orange ≈ 70°, yellow ≈ 100°, green ≈ 135°, cyan ≈ 195°, blue ≈ 305°, purple ≈ 328°
  if (h < 20 || h >= 342) return 'roza';
  if (h < 55) return 'crvena';
  if (h < 85) return 'narandžasta';
  if (h < 115) return 'žuta';
  if (h < 170) return 'zelena';
  if (h < 240) return 'tirkizna';
  if (h < 316) return 'plava';
  return 'ljubičasta';
}

export function median(arr) {
  const s = [...arr].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export class Emitter {
  constructor() { this._h = {}; }
  on(t, f) { (this._h[t] ||= []).push(f); return this; }
  emit(t, ...a) { (this._h[t] || []).forEach(f => f(...a)); }
}
