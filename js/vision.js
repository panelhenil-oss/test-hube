// Seeing players: MediaPipe finds bodies, we test whether the crosshair (frame centre) is on one,
// then tell who it is by shirt colour and/or a printed ArUco marker.
import { FilesetResolver, PoseLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';
import { rgb2lab, labDist, median } from './util.js';

const MP_WASM = new URL('../vendor/mediapipe/wasm', import.meta.url).href;
const MODEL = {
  lite: ['models/pose_landmarker_lite.task', 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'],
  full: ['models/pose_landmarker_full.task', 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task']
};
export const MARKERS = 8;   // printed markers 1..8 = dictionary ids 0..7

const NOSE = 0, LEAR = 7, REAR = 8, LSH = 11, RSH = 12, LEL = 13, REL = 14, LWR = 15, RWR = 16,
  LHIP = 23, RHIP = 24, LKN = 25, RKN = 26, LAN = 27, RAN = 28;
// limb capsules: [from, to, radius as a share of shoulder width]
const LIMBS = [[LSH, LEL, .14], [RSH, REL, .14], [LEL, LWR, .11], [REL, RWR, .11], [LHIP, LKN, .19], [RHIP, RKN, .19], [LKN, LAN, .15], [RKN, RAN, .15]];
export const BONES = [[LSH, RSH], [LSH, LHIP], [RSH, RHIP], [LHIP, RHIP], ...LIMBS.map(l => [l[0], l[1]])];

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function segDist(p, a, b) {
  const vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / l2));
  return Math.hypot(p.x - a.x - t * vx, p.y - a.y - t * vy);
}
function inPoly(p, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}
const polyDist = (p, poly) => Math.min(...poly.map((a, i) => segDist(p, a, poly[(i + 1) % poly.length])));

// Turn 33 normalised landmarks into simple shapes (head circle, torso quad, limb capsules) in pixels.
function makeBody(lms, W, H) {
  const hasVis = lms.some(p => (p.visibility || 0) > 0.01);
  const P = lms.map(p => ({
    x: p.x * W, y: p.y * H,
    ok: hasVis ? p.visibility > 0.45 : p.x > -0.05 && p.x < 1.05 && p.y > -0.05 && p.y < 1.05
  }));
  let sw;
  if (P[LSH].ok && P[RSH].ok) sw = dist(P[LSH], P[RSH]);
  else if (P[LHIP].ok && P[RHIP].ok) sw = dist(P[LHIP], P[RHIP]) * 1.4;
  else if (P[LEAR].ok && P[REAR].ok) sw = dist(P[LEAR], P[REAR]) * 2.4;
  else {
    const ok = P.filter(p => p.ok); if (ok.length < 4) return null;
    const xs = ok.map(p => p.x); sw = (Math.max(...xs) - Math.min(...xs)) * 0.6;
  }
  // seen from the side the shoulders overlap: torso length keeps the size honest
  if (P[LSH].ok && P[LHIP].ok) sw = Math.max(sw, dist(P[LSH], P[LHIP]) * 0.5);
  if (P[RSH].ok && P[RHIP].ok) sw = Math.max(sw, dist(P[RSH], P[RHIP]) * 0.5);
  sw = Math.max(sw, 6);

  const b = { P, sw, head: null, torso: null, raw: null };
  // "down" direction of the body: from the head towards the hips
  let down = { x: 0, y: 1 };
  if (P[LSH].ok && P[RSH].ok) {
    const dx = P[RSH].x - P[LSH].x, dy = P[RSH].y - P[LSH].y, l = Math.hypot(dx, dy) || 1;
    down = { x: -dy / l, y: dx / l };
    const mid = { x: (P[LSH].x + P[RSH].x) / 2, y: (P[LSH].y + P[RSH].y) / 2 };
    const ref = P[NOSE].ok ? P[NOSE] : P[LHIP].ok ? { x: 2 * mid.x - P[LHIP].x, y: 2 * mid.y - P[LHIP].y } : { x: mid.x, y: mid.y - 1 };
    if ((ref.x - mid.x) * down.x + (ref.y - mid.y) * down.y > 0) down = { x: -down.x, y: -down.y };
  }
  const len = sw * 1.35;
  let q = null;
  if (P[LSH].ok && P[RSH].ok) {
    const hl = P[LHIP].ok ? P[LHIP] : { x: P[LSH].x + down.x * len, y: P[LSH].y + down.y * len };
    const hr = P[RHIP].ok ? P[RHIP] : { x: P[RSH].x + down.x * len, y: P[RSH].y + down.y * len };
    q = [P[LSH], P[RSH], hr, hl];
  } else if (P[LHIP].ok && P[RHIP].ok) {
    q = [{ x: P[LHIP].x - down.x * len, y: P[LHIP].y - down.y * len }, { x: P[RHIP].x - down.x * len, y: P[RHIP].y - down.y * len }, P[RHIP], P[LHIP]];
  }
  if (q) {
    b.raw = q;
    const c = { x: q.reduce((s, p) => s + p.x, 0) / 4, y: q.reduce((s, p) => s + p.y, 0) / 4 };
    b.torso = q.map(p => ({ x: c.x + (p.x - c.x) * 1.15, y: c.y + (p.y - c.y) * 1.15 }));
  }
  if (P[NOSE].ok) b.head = { x: P[NOSE].x - down.x * sw * 0.12, y: P[NOSE].y - down.y * sw * 0.12, r: sw * 0.34 };
  else if (P[LEAR].ok && P[REAR].ok) b.head = { x: (P[LEAR].x + P[REAR].x) / 2, y: (P[LEAR].y + P[REAR].y) / 2, r: sw * 0.34 };
  else if (P[LSH].ok && P[RSH].ok) b.head = { x: (P[LSH].x + P[RSH].x) / 2 - down.x * sw * 0.55, y: (P[LSH].y + P[RSH].y) / 2 - down.y * sw * 0.55, r: sw * 0.3 };

  // bounding box for marker search and drawing
  const pts = P.filter(p => p.ok).concat(b.torso || []);
  if (b.head) pts.push({ x: b.head.x, y: b.head.y - b.head.r });
  if (!pts.length) return null;
  b.box = { x0: Math.min(...pts.map(p => p.x)), y0: Math.min(...pts.map(p => p.y)), x1: Math.max(...pts.map(p => p.x)), y1: Math.max(...pts.map(p => p.y)) };
  return b;
}

function hitZone(b, p, extra) {
  if (b.head && dist(b.head, p) <= b.head.r + extra) return 'head';
  if (b.torso && (inPoly(p, b.torso) || polyDist(p, b.torso) <= extra)) return 'body';
  for (const [i, j, r] of LIMBS) {
    const A = b.P[i], B = b.P[j];
    if (A.ok && B.ok && segDist(p, A, B) <= r * b.sw + extra) return 'limb';
  }
  return null;
}

export class Vision {
  constructor() {
    this.lm = null; this.aruco = null;
    this.cv = document.createElement('canvas');
    this.cx = this.cv.getContext('2d', { willReadFrequently: true });
    this.mc = document.createElement('canvas');                   // marker crops at video resolution
    this.mx = this.mc.getContext('2d', { willReadFrequently: true });
    this.tiny = document.createElement('canvas'); this.tiny.width = this.tiny.height = 8;
    this.tx = this.tiny.getContext('2d', { willReadFrequently: true });
    this.last = null; this.hist = []; this.lastTs = 0; this.frame = 0;
    this.roster = []; this.self = null; this.allowSelf = false;
    this.recog = 'color'; this.tol = 24; this.ambient = [128, 128, 128];
    this.markerCache = null;
  }

  async init(quality = 'lite', onStep = () => {}) {
    if (this.lm && this.quality === quality) return;
    onStep(0.1, 'Učitavam prepoznavanje tijela…');
    const files = await FilesetResolver.forVisionTasks(MP_WASM);
    onStep(0.45, 'Učitavam model…');
    let path = MODEL[quality][1];
    try { const r = await fetch(MODEL[quality][0], { method: 'HEAD' }); if (r.ok) path = MODEL[quality][0]; } catch {}
    const make = delegate => PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: path, delegate }, runningMode: 'VIDEO', numPoses: 4,
      minPoseDetectionConfidence: 0.45, minPosePresenceConfidence: 0.45, minTrackingConfidence: 0.45
    });
    if (this.lm) { try { this.lm.close(); } catch {} }
    try { this.lm = await make('GPU'); } catch (e) { console.warn('GPU off, CPU', e); this.lm = await make('CPU'); }
    this.quality = quality;
    onStep(0.9, 'Skoro gotovo…');
    if (window.AR && !this.aruco) this.aruco = new AR.Detector({ dictionaryName: 'FOTON8' });
  }

  setVideo(v) { this.video = v; this.hist = []; this.markerCache = null; }
  setRoster(players, selfPid, opts = {}) {
    this.roster = players; this.self = selfPid;
    if (opts.recog) this.recog = opts.recog;
    if (opts.tol) this.tol = opts.tol;
    this.allowSelf = !!opts.allowSelf;
  }

  // One detection pass. zoom > 1 analyses only the middle of the picture (sniper scope).
  detect(zoom = 1, spread = 0) {
    const v = this.video;
    if (!this.lm || !v || v.readyState < 2 || !v.videoWidth) return null;
    const vw = v.videoWidth, vh = v.videoHeight;
    const cw = vw / zoom, ch = vh / zoom, sx = (vw - cw) / 2, sy = (vh - ch) / 2;
    const s = Math.min(1, 640 / Math.max(cw, ch));
    const W = Math.round(cw * s), H = Math.round(ch * s);
    if (this.cv.width !== W || this.cv.height !== H) { this.cv.width = W; this.cv.height = H; }
    this.cx.drawImage(v, sx, sy, cw, ch, 0, 0, W, H);
    let ts = Math.round(performance.now()); if (ts <= this.lastTs) ts = this.lastTs + 1; this.lastTs = ts;
    let res;
    try { res = this.lm.detectForVideo(this.cv, ts); } catch (e) { console.warn(e); return null; }
    this.frame++;
    const crop = { sx, sy, cw, ch, s, W, H, zoom, vw, vh };
    const bodies = (res.landmarks || []).map(l => makeBody(l, W, H)).filter(Boolean);
    const c = { x: W / 2, y: H / 2 }, extra = spread * Math.max(W, H);
    let best = null;
    for (const b of bodies) {
      const zone = hitZone(b, c, extra);
      if (zone && (!best || b.sw > best.b.sw)) best = { b, zone };
    }
    let target = null;
    if (best) {
      target = { zone: best.zone, size: best.b.sw / Math.max(W, H) / zoom, body: best.b, id: null, how: '', lab: null, marker: null, d: null };
      this.identify(target, crop);
    } else if (this.recog !== 'color') {
      // body not found, but a marker under the crosshair still counts (checked every other frame, kept 300 ms)
      const cc = this.centerCache;
      if (this.frame % 2 === 0 || !cc) { target = this.markerAtCenter(crop); this.centerCache = { t: performance.now(), target }; }
      else if (performance.now() - cc.t < 300) target = cc.target;
    }
    if (this.frame % 15 === 0) this.measureAmbient();
    this.pushHist(target);
    this.last = { t: performance.now(), bodies, target, crop };
    return this.last;
  }

  identify(t, crop) {
    const cand = this.roster.filter(p => this.allowSelf || p.pid !== this.self);
    // 1) printed marker on the chest/back
    if (this.recog !== 'color' && this.aruco) {
      const bx = t.body.box, pad = t.body.sw * 0.25;
      const key = Math.round((bx.x0 + bx.x1) / 40) + ':' + Math.round((bx.y0 + bx.y1) / 40);
      let m = null;
      if (this.markerCache && this.markerCache.key === key && performance.now() - this.markerCache.t < 450) m = this.markerCache.m;
      else if (this.frame % 2 === 0 || !this.markerCache) {
        m = this.scanMarkers(crop, bx.x0 - pad, bx.y0 - pad, bx.x1 - bx.x0 + 2 * pad, bx.y1 - bx.y0 + 2 * pad)[0] || null;
        this.markerCache = { key, m, t: performance.now() };
      }
      if (m) {
        t.marker = m.n;
        const p = cand.find(p => p.marker === m.n);
        if (p) { t.id = p.pid; t.how = 'znak'; return; }
      }
    }
    // 2) shirt colour
    if (this.recog !== 'marker' && t.body.raw) {
      const lab = this.sampleTorso(t.body.raw);
      t.lab = lab;
      if (!lab) return;
      const scored = cand.filter(p => p.lab).map(p => ({ p, d: labDist(lab, p.lab) })).sort((a, b) => a.d - b.d);
      if (!scored.length) return;
      const [a, b] = scored;
      t.d = a.d;
      if (a.d <= this.tol && (!b || b.d - a.d > 5 || a.d < this.tol * 0.45)) { t.id = a.p.pid; t.how = 'boja'; }
    }
  }

  // Median colour of the middle of the torso (away from arms and the edges).
  sampleTorso(q) {
    const [sl, sr, hr, hl] = q;
    const W = this.cv.width, H = this.cv.height;
    const x0 = Math.max(0, Math.floor(Math.min(sl.x, sr.x, hr.x, hl.x))), y0 = Math.max(0, Math.floor(Math.min(sl.y, sr.y, hr.y, hl.y)));
    const x1 = Math.min(W - 1, Math.ceil(Math.max(sl.x, sr.x, hr.x, hl.x))), y1 = Math.min(H - 1, Math.ceil(Math.max(sl.y, sr.y, hr.y, hl.y)));
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (w < 4 || h < 4) return null;
    const d = this.cx.getImageData(x0, y0, w, h).data;
    const L = [], A = [], B = [];
    for (const u of [0.3, 0.4, 0.5, 0.6, 0.7]) for (const v of [0.2, 0.32, 0.44, 0.56, 0.68]) {
      const tx = sl.x + (sr.x - sl.x) * u, ty = sl.y + (sr.y - sl.y) * u;
      const bx = hl.x + (hr.x - hl.x) * u, by = hl.y + (hr.y - hl.y) * u;
      const px = Math.round(tx + (bx - tx) * v) - x0, py = Math.round(ty + (by - ty) * v) - y0;
      if (px < 1 || py < 1 || px >= w - 1 || py >= h - 1) continue;
      let r = 0, g = 0, bl = 0;
      for (let yy = -1; yy <= 1; yy++) for (let xx = -1; xx <= 1; xx++) { const i = ((py + yy) * w + px + xx) * 4; r += d[i]; g += d[i + 1]; bl += d[i + 2]; }
      const lab = rgb2lab(r / 9, g / 9, bl / 9); L.push(lab[0]); A.push(lab[1]); B.push(lab[2]);
    }
    if (L.length < 6) return null;
    return [median(L), median(A), median(B)];
  }

  // Look for printed markers in a rectangle given in analysis-canvas pixels. Reads the full-res video.
  scanMarkers(crop, x, y, w, h) {
    if (!this.aruco || w < 8 || h < 8) return [];
    const k = 1 / crop.s;
    let vx = crop.sx + x * k, vy = crop.sy + y * k, vw = w * k, vh = h * k;
    vx = Math.max(0, vx); vy = Math.max(0, vy); vw = Math.min(crop.vw - vx, vw); vh = Math.min(crop.vh - vy, vh);
    if (vw < 16 || vh < 16) return [];
    const sc = Math.min(1, 520 / Math.max(vw, vh)), mw = Math.round(vw * sc), mh = Math.round(vh * sc);
    if (this.mc.width !== mw || this.mc.height !== mh) { this.mc.width = mw; this.mc.height = mh; }
    this.mx.drawImage(this.video, vx, vy, vw, vh, 0, 0, mw, mh);
    let found = [];
    try { found = this.aruco.detect(this.mx.getImageData(0, 0, mw, mh)); } catch (e) { return []; }
    return found.filter(m => m.id >= 0 && m.id < MARKERS).map(m => {
      const cx = m.corners.reduce((s, c) => s + c.x, 0) / 4, cy = m.corners.reduce((s, c) => s + c.y, 0) / 4;
      const side = Math.hypot(m.corners[0].x - m.corners[1].x, m.corners[0].y - m.corners[1].y);
      // back to analysis-canvas pixels
      return { n: m.id + 1, x: ((vx + cx / sc) - crop.sx) * crop.s, y: ((vy + cy / sc) - crop.sy) * crop.s, side: side / sc * crop.s };
    });
  }

  markerAtCenter(crop) {
    const W = crop.W, H = crop.H, r = Math.min(W, H) * 0.22;
    const ms = this.scanMarkers(crop, W / 2 - r, H / 2 - r, 2 * r, 2 * r);
    const m = ms.find(m => Math.hypot(m.x - W / 2, m.y - H / 2) < Math.max(m.side * 2.2, 14));
    if (!m) return null;
    const p = this.roster.find(p => p.marker === m.n && (this.allowSelf || p.pid !== this.self));
    return { zone: 'body', size: m.side * 2.5 / Math.max(W, H) / crop.zoom, body: null, id: p ? p.pid : null, how: p ? 'znak' : '', marker: m.n, lab: null, d: null };
  }

  pushHist(t) {
    const tm = performance.now();
    this.hist.push({ t: tm, id: t ? t.id : undefined });
    while (this.hist.length > 5) this.hist.shift();
  }

  // Who is under the crosshair right now, smoothed over the last few frames so one bad frame doesn't decide.
  current() {
    const L = this.last; if (!L || performance.now() - L.t > 260 || !L.target) return null;
    const t = { ...L.target };
    if (t.id == null) {
      const recent = this.hist.filter(h => performance.now() - h.t < 400 && h.id != null).map(h => h.id);
      if (recent.length >= 2 && recent.every(id => id === recent[0])) { t.id = recent[0]; t.how = t.how || 'praćenje'; }
    }
    return t;
  }

  measureAmbient() {
    try {
      this.tx.drawImage(this.cv, 0, 0, 8, 8);
      const d = this.tx.getImageData(0, 0, 8, 8).data; let r = 0, g = 0, b = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
      this.ambient = [r / 64, g / 64, b / 64];
    } catch {}
  }

  // Calibration: colour of the biggest person in view (their own shirt).
  scanOnce() {
    const L = this.detect(1, 0);
    if (!L) return { ok: false, msg: 'Kamera se pali…' };
    if (!L.bodies.length) return { ok: false, msg: 'Ne vidim nikoga. Odmakni telefon da se vide ramena i stomak.', L };
    const b = L.bodies.reduce((a, c) => c.sw > a.sw ? c : a);
    if (!b.raw || !(b.P[LSH].ok && b.P[RSH].ok)) return { ok: false, msg: 'Vidim te, ali ne vidim ramena. Odmakni se malo.', L, b };
    if (b.sw / Math.max(L.crop.W, L.crop.H) < 0.08) return { ok: false, msg: 'Predaleko si. Približi se.', L, b };
    const lab = this.sampleTorso(b.raw);
    if (!lab) return { ok: false, msg: 'Pomjeri se da stomak bude u kadru.', L, b };
    if (lab[0] < 8) return { ok: false, msg: 'Premračno je. Upali svjetlo ili izađi napolje.', L, b };
    return { ok: true, lab, L, b };
  }
}
