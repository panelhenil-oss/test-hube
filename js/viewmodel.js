// 3D guns with Three.js: the first-person gun over the camera picture, and the turntable on the weapon screen.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const cache = new Map();

// Loads a gun once and keeps it. Also finds the muzzle: the most forward (-Z) vertices.
export function loadGun(w) {
  if (!cache.has(w.id)) cache.set(w.id, new Promise(res => {
    loader.load(w.file + '?v=1', g => {
      const root = g.scene; root.updateMatrixWorld(true);
      root.traverse(o => { if (o.isMesh) { o.frustumCulled = false; if (o.material) o.material.envMapIntensity = 1.0; } });
      res({ root, muzzle: findMuzzle(root), box: new THREE.Box3().setFromObject(root) });
    }, undefined, err => { console.warn('model', w.file, err); res(placeholder()); });
  }));
  return cache.get(w.id);
}

function findMuzzle(root) {
  let minZ = Infinity; const v = new THREE.Vector3(), pts = [];
  root.traverse(o => {
    if (!o.isMesh) return; const p = o.geometry.attributes.position; if (!p) return;
    for (let i = 0; i < p.count; i += 1) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); if (v.z < minZ) minZ = v.z; pts.push(v.x, v.y, v.z); }
  });
  let x = 0, y = 0, n = 0;
  for (let i = 0; i < pts.length; i += 3) if (pts[i + 2] < minZ + 0.012) { x += pts[i]; y += pts[i + 1]; n++; }
  return new THREE.Vector3(n ? x / n : 0, n ? y / n : 0.05, minZ);
}

function placeholder() {
  const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: 0x2b2d31, metalness: 0.7, roughness: 0.35 });
  const add = (w, h, d, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); g.add(b); };
  add(0.035, 0.06, 0.42, 0, 0.05, -0.1); add(0.03, 0.1, 0.04, 0, -0.02, 0.02); add(0.016, 0.016, 0.25, 0, 0.065, -0.42); add(0.03, 0.05, 0.18, 0, 0.03, 0.18);
  return { root: g, muzzle: new THREE.Vector3(0, 0.065, -0.545), box: new THREE.Box3().setFromObject(g) };
}

function flashTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,230,1)'); g.addColorStop(0.18, 'rgba(255,220,120,0.95)'); g.addColorStop(0.45, 'rgba(255,140,40,0.45)'); g.addColorStop(1, 'rgba(255,90,20,0)');
  x.fillStyle = g; x.translate(64, 64);
  for (let i = 0; i < 6; i++) { x.rotate(Math.PI / 3); x.beginPath(); x.moveTo(-6, 0); x.lineTo(0, -62); x.lineTo(6, 0); x.fill(); }
  x.beginPath(); x.arc(0, 0, 30, 0, 7); x.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function makeRenderer(canvas) {
  const r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
  r.setClearColor(0x000000, 0);
  return r;
}
function envFor(renderer) {
  const pm = new THREE.PMREMGenerator(renderer);
  return pm.fromScene(new RoomEnvironment(), 0.04).texture;
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class ViewModel {
  constructor(canvas) {
    this.canvas = canvas;
    this.r = makeRenderer(canvas);
    this.scene = new THREE.Scene();
    this.scene.environment = envFor(this.r);
    this.cam = new THREE.PerspectiveCamera(52, 1, 0.01, 60);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x404040, 0.6); this.scene.add(this.hemi);
    this.key = new THREE.DirectionalLight(0xffffff, 1.6); this.key.position.set(1, 2, 1.5); this.scene.add(this.key);
    this.base = new THREE.Group(); this.scene.add(this.base);      // weapon placement (per weapon)
    this.hold = new THREE.Group(); this.base.add(this.hold);       // animation offsets
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.flash.visible = false; this.hold.add(this.flash);
    this.flashLight = new THREE.PointLight(0xffb060, 0, 1.2, 2); this.hold.add(this.flashLight);
    const tg = new THREE.CylinderGeometry(0.0025, 0.0025, 1, 6, 1, true); tg.rotateX(Math.PI / 2); tg.translate(0, 0, -0.5);
    this.tracer = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.scene.add(this.tracer);
    this.gun = null; this.w = null; this.muzzle = new THREE.Vector3();
    this.k = { z: 0, vz: 0, x: 0, vx: 0, y: 0, vy: 0 };   // recoil springs
    this.raise = 1; this.reloadT = null; this.ads = 0; this.adsOn = false; this.pumpT = -1; this.boltT = -1;
    this.sway = { x: 0, y: 0 }; this.time = 0; this.flashT = 0; this.tracerT = 0;
    this.visible = true;
    this.resize(); addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    this.r.setSize(w, h, false); this.cam.aspect = w / h;
    // portrait screens: push the gun a little lower and wider-angle so it does not cover the crosshair
    this.portrait = h > w; this.cam.fov = this.portrait ? 62 : 52;
    this.cam.updateProjectionMatrix();
    if (this.w) this.place();
  }

  async setWeapon(w) {
    this.w = w; this.raise = 0;
    const g = await loadGun(w);
    if (this.w !== w) return;
    if (this.gun) this.hold.remove(this.gun);
    this.gun = g.root.clone(true); this.hold.add(this.gun);
    this.muzzle.copy(g.muzzle);
    this.flash.position.copy(g.muzzle).add(new THREE.Vector3(0, 0, -0.03));
    this.flashLight.position.copy(this.flash.position);
    this.place();
  }

  place() {
    const v = this.w.vm, p = this.portrait;
    // portrait: the screen is narrow, so the gun moves toward the middle, between the two fire buttons
    this.basePos = new THREE.Vector3(v.pos[0] * (p ? 0.32 : 1), v.pos[1] * (p ? 0.95 : 1), v.pos[2] * (p ? 1.05 : 1));
    this.adsPos = new THREE.Vector3(...v.ads);
    this.base.rotation.set(v.rot[0], v.rot[1] * (p ? 0.4 : 1), v.rot[2]);
  }

  fire() {
    const w = this.w; if (!w) return;
    const s = w.recoil || 1;
    this.k.vz += 1.6 * s; this.k.vx += 5.5 * s * (0.8 + Math.random() * 0.4); this.k.vy += (Math.random() - 0.5) * 2 * s;
    this.flashT = 0.05; this.flash.visible = true;
    this.flash.material.rotation = Math.random() * Math.PI;
    const sz = (w.sound === 'shotgun' || w.sound === 'sniper' ? 0.2 : w.sound === 'magnum' ? 0.15 : 0.12) * (0.85 + Math.random() * 0.3);
    this.flash.scale.set(sz, sz, sz);
    this.tracerT = 0.06;
    if (w.pump) this.pumpT = 0; if (w.bolt) this.boltT = 0;
  }
  reload(dur) { this.reloadT = { t: 0, dur }; }
  cancelReload() { this.reloadT = null; }
  setAds(on) { this.adsOn = on; }
  addSway(dx, dy) { this.sway.x += dx; this.sway.y += dy; }

  update(dt, ambient) {
    this.time += dt;
    if (!this.w) return;
    const k = this.k, st = 220, dmp = 22;                       // stiff, damped springs back to rest
    k.vz += (-st * k.z - dmp * k.vz) * dt; k.z += k.vz * dt;
    k.vx += (-st * k.x - dmp * k.vx) * dt; k.x += k.vx * dt;
    k.vy += (-st * k.y - dmp * k.vy) * dt; k.y += k.vy * dt;
    this.raise = Math.min(1, this.raise + dt * 3.2);
    this.ads += ((this.adsOn ? 1 : 0) - this.ads) * Math.min(1, dt * 12);
    this.sway.x *= Math.pow(0.02, dt); this.sway.y *= Math.pow(0.02, dt);

    const pos = this.basePos.clone().lerp(this.adsPos, this.ads);
    const h = this.hold; h.position.set(0, 0, 0); h.rotation.set(0, 0, 0);
    // idle breathing
    const br = 1 - this.ads * 0.8;
    h.position.y += Math.sin(this.time * 1.6) * 0.0025 * br; h.position.x += Math.sin(this.time * 0.8) * 0.0015 * br;
    // gun lags behind phone movement
    h.position.x += -this.sway.x * 0.02; h.position.y += this.sway.y * 0.02; h.rotation.y += this.sway.x * 0.08; h.rotation.x += this.sway.y * 0.05;
    // recoil
    h.position.z += k.z * 0.05; h.rotation.x += k.x * 0.045 * (1 - this.ads * 0.5); h.rotation.y += k.y * 0.02;
    // raise after switching
    const lo = 1 - smooth(0, 1, this.raise); h.position.y -= lo * 0.25; h.rotation.x -= lo * 0.6;
    // reload: lower, tilt, a knock when the magazine goes in, back up
    if (this.reloadT) {
      const R = this.reloadT; R.t += dt; const p = R.t / R.dur;
      if (p >= 1) this.reloadT = null;
      else {
        const a = smooth(0, 0.22, p) * (1 - smooth(0.78, 1, p));
        h.position.y -= a * 0.07; h.position.x -= a * 0.02; h.rotation.z += a * 0.55; h.rotation.x += a * 0.25;
        const knock = Math.exp(-Math.pow((p - 0.56) * 18, 2)); h.position.y += knock * 0.012; h.rotation.x += knock * 0.06;
      }
    }
    if (this.pumpT >= 0) { this.pumpT += dt; const p = this.pumpT / 0.5; if (p > 1) this.pumpT = -1; else { const a = Math.sin(Math.min(1, Math.max(0, (p - 0.2) / 0.8)) * Math.PI); h.position.z += a * 0.03; h.rotation.z += a * 0.08; } }
    if (this.boltT >= 0) { this.boltT += dt; const p = this.boltT / 0.9; if (p > 1) this.boltT = -1; else if (!this.adsOn) { const a = Math.sin(Math.min(1, Math.max(0, (p - 0.15) / 0.85)) * Math.PI); h.rotation.z -= a * 0.22; h.position.y -= a * 0.02; } }
    this.base.position.copy(pos);

    // flash + tracer
    if (this.flashT > 0) { this.flashT -= dt; this.flashLight.intensity = 3; if (this.flashT <= 0) { this.flash.visible = false; this.flashLight.intensity = 0; } }
    if (this.tracerT > 0) {
      this.tracerT -= dt;
      this.scene.updateMatrixWorld();
      const from = this.hold.localToWorld(this.muzzle.clone()), to = new THREE.Vector3(0, 0, -25);
      this.tracer.position.copy(from); this.tracer.lookAt(to); this.tracer.rotateY(Math.PI);
      this.tracer.scale.set(1, 1, from.distanceTo(to));
      this.tracer.material.opacity = Math.max(0, this.tracerT / 0.06) * 0.7;
    } else this.tracer.material.opacity = 0;

    // match the camera picture's light
    if (ambient) {
      const [r, g, b] = ambient, lum = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
      this.hemi.color.setRGB(r / 255 * 0.6 + 0.4, g / 255 * 0.6 + 0.4, b / 255 * 0.6 + 0.4);
      const e = 0.55 + lum * 0.9; this.hemi.intensity = 0.4 + lum; this.key.intensity = 0.8 + lum * 1.4;
      this.r.toneMappingExposure += (e - this.r.toneMappingExposure) * Math.min(1, dt * 2);
    }
    const hideForScope = this.w.scope && this.ads > 0.7;
    this.hold.visible = this.visible && !hideForScope;
  }

  render() { this.r.render(this.scene, this.cam); }
}

// Turntable for the weapon screen and the home screen.
export class Showcase {
  constructor(canvas, opts = {}) {
    this.canvas = canvas; this.r = makeRenderer(canvas);
    this.scene = new THREE.Scene(); this.scene.environment = envFor(this.r);
    this.cam = new THREE.PerspectiveCamera(30, 1, 0.01, 50);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x303030, 0.5));
    const k = new THREE.DirectionalLight(0xffe2cc, 2.2); k.position.set(-1, 1.5, 2); this.scene.add(k);
    const rim = new THREE.DirectionalLight(0xff7a40, 2.5); rim.position.set(2, 0.5, -2); this.scene.add(rim);
    this.pivot = new THREE.Group(); this.scene.add(this.pivot);
    this.angle = opts.angle ?? 0.6; this.tilt = opts.tilt ?? 0.15; this.auto = opts.auto ?? 0.35; this.drag = null; this.on = false;
    canvas.addEventListener('pointerdown', e => { this.drag = { x: e.clientX, a: this.angle }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', e => { if (this.drag) this.angle = this.drag.a + (e.clientX - this.drag.x) * 0.012; });
    canvas.addEventListener('pointerup', () => this.drag = null);
    canvas.addEventListener('pointercancel', () => this.drag = null);
    this.loop = this.loop.bind(this); this.last = 0;
  }
  async show(w) {
    this.cur = w;
    const g = await loadGun(w); if (this.cur !== w) return;
    this.pivot.clear();
    const m = g.root.clone(true), box = new THREE.Box3().setFromObject(m), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    m.position.sub(c); this.pivot.add(m);
    this.radius = Math.max(size.x, size.y, size.z);
  }
  start() { if (!this.on) { this.on = true; requestAnimationFrame(this.loop); } }
  stop() { this.on = false; }
  loop(t) {
    if (!this.on) return;
    const dt = Math.min(0.05, (t - this.last) / 1000 || 0); this.last = t;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (w && h) {
      if (this.canvas.width !== Math.round(w * this.r.getPixelRatio())) { this.r.setSize(w, h, false); }
      this.cam.aspect = w / h;
      const fit = (this.radius || 0.8) / 2 / Math.tan(THREE.MathUtils.degToRad(this.cam.fov / 2)) / Math.min(1, this.cam.aspect * 0.9);
      this.cam.position.set(0, fit * 0.25, fit * 1.25); this.cam.lookAt(0, 0, 0); this.cam.updateProjectionMatrix();
      if (!this.drag) this.angle += this.auto * dt;
      this.pivot.rotation.set(this.tilt, this.angle, 0);
      this.r.render(this.scene, this.cam);
    }
    requestAnimationFrame(this.loop);
  }
}
