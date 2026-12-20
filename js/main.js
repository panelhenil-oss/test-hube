// FOTON — game flow: screens, rooms, match rules (host decides), shooting, HUD.
import { $, $$, store, toast, modal, loading, randCode, randId, fmtTime, labCss, colorName, labDist, esc, median } from './util.js';
import { WEAPONS, WPN, damage, stats } from './weapons.js';
import { Sfx } from './audio.js';
import { Vision, BONES, MARKERS } from './vision.js';
import { Net } from './net.js';
import { ViewModel, Showcase, loadGun } from './viewmodel.js';

const sfx = new Sfx(), vision = new Vision(), net = new Net();
const RESPAWN_MS = 6000, PROTECT_MS = 3000, COUNTDOWN_MS = 3000, MAX_PLAYERS = 8;
const TEAM = ['Crveni', 'Plavi'];

const me = {
  pid: store.get('pid') || randId(), name: store.get('name', ''), lab: store.get('lab', null),
  weapon: store.get('weapon', 'akm'), marker: store.get('marker', null), quality: store.get('quality', 'lite')
};
store.set('pid', me.pid);
if (!WPN[me.weapon]) me.weapon = 'akm';

let role = null;            // 'host' | 'guest' | 'solo'
let R = null;               // host only: the authoritative room
let view = null, viewAt = 0; // what every phone shows: last room snapshot from the host
const peerOf = {}, pidOf = {};
let screen = 'home';

// ---------------------------------------------------------------- screens
const onShow = {}, onHide = {};
function show(id) {
  if (screen !== id) onHide[screen]?.();
  $$('.screen').forEach(s => s.classList.toggle('on', s.id === 's-' + id));
  screen = id; onShow[id]?.();
}

// ---------------------------------------------------------------- camera
let stream = null, streamFacing = null;
async function startCam(video, facing) {
  if (!window.isSecureContext) throw new Error('Igra mora biti otvorena preko https:// linka da bi kamera radila.');
  if (!stream || streamFacing !== facing || stream.getVideoTracks()[0]?.readyState !== 'live') {
    stopCam();
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false
    });
    streamFacing = facing;
  }
  video.srcObject = stream; video.muted = true; video.setAttribute('playsinline', '');
  await video.play().catch(() => {});
}
function stopCam() { stream?.getTracks().forEach(t => t.stop()); stream = null; streamFacing = null; }
function camError(e) {
  const m = e?.name === 'NotAllowedError' ? 'Kamera je blokirana. Dozvoli kameru za ovu stranicu u postavkama browsera.'
    : e?.name === 'NotFoundError' ? 'Ne nalazim kameru na ovom uređaju.' : (e?.message || 'Kamera ne radi.');
  modal('<h3>Kamera</h3><p>' + esc(m) + '</p>');
}

async function ensureVision() {
  if (vision.lm && vision.quality === me.quality) return true;
  try {
    loading(true, 'Palim prepoznavanje…', 0.05);
    await vision.init(me.quality, (f, msg) => loading(true, 'Palim prepoznavanje…', f, msg));
    loading(false); return true;
  } catch (e) {
    loading(false); console.error(e);
    modal('<h3>Prepoznavanje ne radi</h3><p>Nisam uspio učitati model za prepoznavanje tijela. Provjeri internet i osvježi stranicu.</p><p style="color:var(--dim);font-size:13px">' + esc(e.message || e) + '</p>');
    return false;
  }
}

// first touch anywhere: unlock sound and (on iPhone) motion sensors for gun sway
let motionAsked = false;
addEventListener('pointerdown', () => {
  sfx.unlock();
  if (!motionAsked && typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) {
    motionAsked = true; DeviceOrientationEvent.requestPermission().catch(() => {});
  }
}, { capture: true });

// ---------------------------------------------------------------- home
const homeShow = new Showcase($('#home-canvas'), { angle: -0.9, tilt: 0.12, auto: 0.25 });
onShow.home = () => {
  $('#in-name').value = me.name; refreshMe();
  homeShow.show(WPN[me.weapon]).then(() => homeShow.start());
};
onHide.home = () => homeShow.stop();
function refreshMe() {
  $('#me-swatch').style.background = me.lab ? labCss(me.lab) : '';
  $('#me-color-txt').textContent = me.lab ? 'Majica: ' + colorName(me.lab) : 'Majica još nije skenirana';
}
$('#in-name').addEventListener('input', e => { me.name = e.target.value.trim().slice(0, 14); store.set('name', me.name); });
$('#in-code').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, ''); });
$('#b-scan').onclick = () => openScan('home');
$('#b-help').onclick = () => modal(HELP);
$('#b-credits').onclick = e => { e.preventDefault(); modal(credits()); };
$('#b-create').onclick = () => needName() && createRoom();
$('#b-join').onclick = () => {
  const code = $('#in-code').value.trim().toUpperCase();
  if (code.length !== 4) return toast('Upiši kod sobe (4 slova)');
  needName() && joinRoom(code);
};
$('#b-train').onclick = startTraining;
function needName() {
  if (!me.name) { toast('Prvo upiši svoje ime'); $('#in-name').focus(); return false; }
  return true;
}

const HELP = `<h3>Kako se igra</h3><ol>
<li><b>Skeniraj majicu</b> (svako na svom telefonu). Igra zapamti boju i po njoj zna koga si pogodio. Majice neka budu jasno različitih boja.</li>
<li>Jedan igrač klikne <b>Napravi sobu</b> i pošalje link ili kod od 4 slova. Ostali kliknu <b>Uđi u sobu</b>.</li>
<li>Host bira način igre i pokreće meč. Nišani tako da je osoba na sredini ekrana i pritisni veliko narandžasto dugme.</li>
<li>Pogodak u glavu nosi više. Sačmarica je jaka samo izbliza, snajper je jak i daleko (dugme s nišanom uključuje optiku).</li>
<li>Kad padneš, vraćaš se za 6 sekundi i 3 sekunde te niko ne može pogoditi.</li></ol>
<p><b>Znakovi za štampu:</b> za najtačnije prepoznavanje isprintaj svoj broj (dva puta) i zalijepi ga na prsa i leđa. Broj vidiš u sobi pored svog imena.</p>
<p><b>Veza:</b> najbolje radi kad su svi na istom Wi-Fi-ju ili na hotspotu jednog telefona. Host neka ne gasi ekran.</p>
<p><b>Sigurnost:</b> igrajte samo s ljudima koji znaju da igrate, gledajte gdje trčite, bez ulica, stepenica i prolaznika.</p>`;
function credits() {
  return '<h3>Zasluge za 3D modele</h3><p>Sva oružja su modeli sa Sketchfaba pod licencom <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>. Modeli su smanjeni i optimizirani za telefon.</p><ul>' +
    WEAPONS.map(w => `<li><a href="${w.credit.url}" target="_blank" rel="noopener">${esc(w.credit.title)}</a> — autor <b>${esc(w.credit.author)}</b></li>`).join('') +
    '</ul><p style="color:var(--dim);font-size:13px">Prepoznavanje tijela: Google MediaPipe (Apache 2.0). Znakovi: js-aruco2 (BSD/MIT). Veza: PeerJS (MIT). 3D: three.js (MIT).</p>';
}

// ---------------------------------------------------------------- shirt scan
let scanFrom = 'home', scanFacing = 'user', scanTimer = 0, scanSamples = [], scanLab = null;
async function openScan(from) {
  scanFrom = from; scanSamples = []; scanLab = null;
  $('#scan-ok').disabled = true; $('#scan-name').textContent = '—'; $('#scan-swatch').style.background = ''; $('#scan-prog').style.width = '0';
  if (!(await ensureVision())) return;
  show('scan');
  try { await startCam($('#scan-video'), scanFacing); } catch (e) { camError(e); show(scanFrom); return; }
  vision.setVideo($('#scan-video'));
  setMirror();
  clearInterval(scanTimer); scanTimer = setInterval(scanTick, 110);
}
function setMirror() {
  const m = scanFacing === 'user';
  $('#scan-video').classList.toggle('mirror', m); $('#scan-overlay').style.transform = m ? 'scaleX(-1)' : '';
  $$('#scan-cam button').forEach(b => b.classList.toggle('on', b.dataset.cam === scanFacing));
}
$$('#scan-cam button').forEach(b => b.onclick = async () => {
  scanFacing = b.dataset.cam; scanSamples = []; setMirror();
  try { await startCam($('#scan-video'), scanFacing); vision.setVideo($('#scan-video')); } catch (e) { camError(e); }
});
function scanTick() {
  if (screen !== 'scan') return;
  const r = vision.scanOnce();
  drawBodies($('#scan-overlay'), r.L, 1, r.b);
  if (scanLab) return;
  if (!r.ok) { $('#scan-msg').textContent = r.msg; if (scanSamples.length) scanSamples.shift(); }
  else {
    scanSamples.push(r.lab);
    $('#scan-msg').textContent = 'Super, stoj mirno…';
    if (scanSamples.length >= 14) {
      scanLab = [0, 1, 2].map(i => median(scanSamples.map(s => s[i])));
      $('#scan-msg').textContent = 'Gotovo! Ako boja izgleda tačno, sačuvaj.';
      $('#scan-ok').disabled = false;
    }
  }
  $('#scan-prog').style.width = Math.min(100, scanSamples.length / 14 * 100) + '%';
  const cur = scanLab || r.lab;
  if (cur) { $('#scan-swatch').style.background = labCss(cur); $('#scan-name').textContent = colorName(cur); }
}
$('#scan-ok').onclick = () => {
  me.lab = scanLab; store.set('lab', me.lab); toast('Boja majice sačuvana: ' + colorName(me.lab));
  sendProfile(); closeScan();
};
$('#scan-back').onclick = closeScan;
function closeScan() { clearInterval(scanTimer); stopCam(); show(scanFrom); }

// ---------------------------------------------------------------- weapons screen
const arsShow = new Showcase($('#show-canvas'), { angle: 0.5, tilt: 0.1, auto: 0.3 });
let arsPick = me.weapon, arsFrom = 'lobby';
function openArsenal(from) { arsFrom = from; arsPick = me.weapon; show('arsenal'); }
onShow.arsenal = () => { renderArsenal(); arsShow.start(); WEAPONS.forEach(w => loadGun(w)); };
onHide.arsenal = () => arsShow.stop();
function renderArsenal() {
  const w = WPN[arsPick];
  $('#ars-title').textContent = w.name; $('#ars-type').textContent = w.type + (w.auto ? ' · automatska' : ' · poluautomatska');
  $('#ars-stats').innerHTML = stats(w).map(([n, f, v]) => `<span>${n}</span><div class="bar"><i style="width:${Math.round(Math.min(1, Math.max(0.05, f)) * 100)}%"></i></div><span>${v}</span>`).join('');
  $('#ars-list').innerHTML = WEAPONS.map(x => `<button data-w="${x.id}" class="${x.id === arsPick ? 'on' : ''}"><b>${esc(x.name)}</b><small>${esc(x.type)}</small></button>`).join('');
  $$('#ars-list button').forEach(b => b.onclick = () => { arsPick = b.dataset.w; renderArsenal(); });
  $('#ars-note').textContent = w.scope ? 'Ima optiku: dugme s nišanom zumira 3,5×. Jedan pogodak u glavu je dovoljan.' : w.shells ? 'Puni se metak po metak. Izbliza najjača, izdaleka slaba.' : w.id === 'deagle' ? 'Uvijek ga imaš i kao drugo oružje (dugme sa strelicama).' : '';
  arsShow.show(w);
}
$('#ars-pick').onclick = () => { me.weapon = arsPick; store.set('weapon', me.weapon); sendProfile(); toast(WPN[arsPick].name + ' je tvoje oružje'); show(arsFrom); };
$('#ars-back').onclick = () => show(arsFrom);

// ---------------------------------------------------------------- rooms
function profile() { return { name: me.name || 'Igrač', lab: me.lab, weapon: me.weapon, marker: me.marker }; }
function sendProfile() {
  if (role === 'host') updatePlayer(me.pid, profile());
  else if (role === 'guest') net.toHost({ t: 'prof', prof: profile() });
}
function clean(p = {}) {
  const o = {};
  if (typeof p.name === 'string') o.name = p.name.trim().slice(0, 14) || 'Igrač';
  if (p.lab === null || (Array.isArray(p.lab) && p.lab.length === 3 && p.lab.every(Number.isFinite))) o.lab = p.lab;
  if (WPN[p.weapon]) o.weapon = p.weapon;
  if (p.marker === null || (Number.isInteger(p.marker) && p.marker >= 1 && p.marker <= MARKERS)) o.marker = p.marker;
  return o;
}

async function createRoom() {
  loading(true, 'Pravim sobu…', 0.4);
  let code = null, err = null;
  for (let i = 0; i < 4 && !code; i++) {
    try { code = await net.host(randCode()); } catch (e) { err = e; if (e.type !== 'unavailable-id') break; }
  }
  loading(false);
  if (!code) return modal('<h3>Ne mogu napraviti sobu</h3><p>Provjeri internet i pokušaj ponovo.</p><p style="color:var(--dim);font-size:13px">' + esc(err?.type || err?.message || '') + '</p>');
  role = 'host';
  R = { code, phase: 'lobby', settings: { mode: 'ffa', recog: 'color', dur: 300, limit: 20, tol: 24 }, players: {}, endsAt: 0, goAt: 0, results: null };
  updatePlayer(me.pid, profile());
  location.hash = code;
  show('lobby');
}

async function joinRoom(code, quiet) {
  if (!quiet) loading(true, 'Ulazim u sobu ' + code + '…', 0.4);
  try {
    await net.join(code);
    role = 'guest';
    net.toHost({ t: 'hello', pid: me.pid, prof: profile() });
    loading(false); location.hash = code;
    if (!quiet) { view = null; show('lobby'); }
    return true;
  } catch (e) {
    loading(false);
    if (!quiet) {
      const m = e.type === 'peer-unavailable' ? `Soba ${code} ne postoji ili je host ugasio igru.`
        : e.message === 'timeout' ? 'Veza ne prolazi. Najlakše: svi na isti Wi-Fi ili na hotspot jednog telefona, pa ponovo.'
          : 'Ne mogu se spojiti: ' + (e.type || e.message);
      modal('<h3>Ulazak nije uspio</h3><p>' + esc(m) + '</p>');
    }
    return false;
  }
}

function leaveRoom() {
  net.close(); role = null; R = null; view = null; endGame();
  history.replaceState(null, '', location.pathname);
  show('home');
}

// ----- host side
function autoTeam() {
  const c = [0, 0]; Object.values(R.players).forEach(p => c[p.team]++);
  return c[0] <= c[1] ? 0 : 1;
}
function freeMarker(pid, want) {
  const used = new Set(Object.values(R.players).filter(p => p.pid !== pid).map(p => p.marker));
  if (want && !used.has(want)) return want;
  for (let n = 1; n <= MARKERS; n++) if (!used.has(n)) return n;
  return null;
}
function updatePlayer(pid, prof) {
  let p = R.players[pid];
  if (!p) {
    if (Object.keys(R.players).length >= MAX_PLAYERS) return false;
    p = R.players[pid] = { pid, name: 'Igrač', lab: null, weapon: 'akm', marker: null, team: autoTeam(), hp: 100, alive: true, k: 0, d: 0, dmg: 0, hs: 0, online: true, respawnAt: 0, protUntil: 0, by: null, byW: null };
    if (R.phase === 'play') p.protUntil = Math.max(Date.now(), R.goAt) + PROTECT_MS;
  }
  const c = clean(prof);
  if ('marker' in c) c.marker = freeMarker(pid, c.marker);
  Object.assign(p, c); p.online = true;
  if (p.marker == null) p.marker = freeMarker(pid);
  if (pid === me.pid && p.marker !== me.marker) { me.marker = p.marker; store.set('marker', me.marker); }
  pushRoom(); return true;
}
function pub() {
  const n = Date.now();
  return {
    code: R.code, phase: R.phase, settings: R.settings, results: R.results,
    remain: R.phase === 'play' ? R.endsAt - n : 0, goIn: R.phase === 'play' ? R.goAt - n : 0,
    players: Object.values(R.players).map(p => ({
      pid: p.pid, name: p.name, lab: p.lab, weapon: p.weapon, marker: p.marker, team: p.team, hp: p.hp, alive: p.alive,
      k: p.k, d: p.d, dmg: p.dmg, hs: p.hs, online: p.online, by: p.by, byW: p.byW,
      respIn: p.alive ? 0 : Math.max(0, p.respawnAt - n), protIn: Math.max(0, p.protUntil - n)
    }))
  };
}
function pushRoom() { if (role !== 'host') return; const s = pub(); net.broadcast({ t: 'room', room: s }); onRoom(s); }
function hostEvent(e) { net.broadcast({ t: 'ev', e }); onEvent(e); }

net.on('msg', (d, from) => {
  if (!d || typeof d !== 'object') return;
  if (role === 'host') {
    if (d.t === 'hello' && typeof d.pid === 'string') {
      pidOf[from] = d.pid; peerOf[d.pid] = from;
      if (!updatePlayer(d.pid, d.prof)) net.send(from, { t: 'full' });
    } else if (d.t === 'prof' && pidOf[from]) updatePlayer(pidOf[from], d.prof);
    else if (d.t === 'shot' && pidOf[from]) applyShot(pidOf[from], d);
  } else if (role === 'guest') {
    if (d.t === 'room') onRoom(d.room);
    else if (d.t === 'ev') onEvent(d.e);
    else if (d.t === 'full') { modal('<h3>Soba je puna</h3><p>Najviše ' + MAX_PLAYERS + ' igrača.</p>'); leaveRoom(); }
  }
});
net.on('left', peer => {
  const pid = pidOf[peer]; if (!pid || !R?.players[pid]) return;
  R.players[pid].online = false;
  if (R.phase === 'lobby') delete R.players[pid];
  pushRoom();
});
net.on('hostlost', async () => {
  if (role !== 'guest') return;
  toast('Veza s hostom je prekinuta. Pokušavam ponovo…', 4000);
  const code = view?.code;
  for (let i = 0; i < 5 && role === 'guest'; i++) {
    await new Promise(r => setTimeout(r, 1500 + i * 1000));
    if (code && await joinRoom(code, true)) { toast('Ponovo si u sobi'); return; }
  }
  if (role === 'guest') { modal('<h3>Host je izašao</h3><p>Veza s hostom je izgubljena.</p>'); leaveRoom(); }
});

function applyShot(pid, m) {
  if (!R || R.phase !== 'play') return;
  const n = Date.now(), a = R.players[pid], b = R.players[m.target], w = WPN[m.w];
  if (!a || !b || !w || pid === m.target || !a.alive || !b.alive) return;
  if (n < R.goAt || n < b.protUntil) return;
  if (R.settings.mode === 'teams' && a.team === b.team) return;
  const zone = ['head', 'body', 'limb'].includes(m.zone) ? m.zone : 'body';
  const dmg = damage(w, zone, Number(m.size) || 0);
  b.hp = Math.max(0, b.hp - dmg); a.dmg += dmg;
  let killed = false;
  if (b.hp <= 0) {
    killed = true; b.alive = false; b.d++; a.k++; if (zone === 'head') a.hs++;
    b.respawnAt = n + RESPAWN_MS; b.by = pid; b.byW = w.id;
  }
  hostEvent({ type: 'hit', by: pid, to: m.target, dmg, zone, w: w.id, killed, hp: b.hp });
  pushRoom();
  if (killed) checkLimit();
}
function checkLimit() {
  const L = R.settings.limit; if (!L) return;
  const ps = Object.values(R.players);
  if (R.settings.mode === 'teams') { const t = [0, 0]; ps.forEach(p => t[p.team] += p.k); if (Math.max(...t) >= L) endMatch(); }
  else if (ps.some(p => p.k >= L)) endMatch();
}
function startMatch() {
  const n = Date.now(), ps = Object.values(R.players);
  R.goAt = n + COUNTDOWN_MS; R.endsAt = R.goAt + R.settings.dur * 1000; R.results = null;
  ps.forEach(p => Object.assign(p, { hp: 100, alive: true, k: 0, d: 0, dmg: 0, hs: 0, by: null, byW: null, respawnAt: 0, protUntil: R.goAt }));
  R.phase = 'play'; pushRoom();
}
function endMatch() {
  if (R.phase !== 'play') return;
  R.phase = 'end';
  const ps = Object.values(R.players).sort((a, b) => b.k - a.k || a.d - b.d || b.dmg - a.dmg);
  let title = ps[0] ? ps[0].name + ' pobjeđuje!' : 'Kraj meča';
  if (R.settings.mode === 'teams') {
    const t = [0, 0]; ps.forEach(p => t[p.team] += p.k);
    title = t[0] === t[1] ? 'Neriješeno ' + t[0] + ' : ' + t[1] : TEAM[t[0] > t[1] ? 0 : 1] + ' pobjeđuju ' + Math.max(...t) + ' : ' + Math.min(...t);
  }
  R.results = { title, order: ps.map(p => p.pid) };
  pushRoom();
}
setInterval(() => {
  if (role !== 'host' || !R || R.phase !== 'play') return;
  const n = Date.now(); let ch = false;
  for (const p of Object.values(R.players)) {
    if (!p.alive && n >= p.respawnAt) { p.alive = true; p.hp = 100; p.protUntil = n + PROTECT_MS; p.by = null; ch = true; }
  }
  if (n >= R.endsAt) { endMatch(); return; }
  if (ch || n - (R.lastPush || 0) > 2000) { R.lastPush = n; pushRoom(); }
}, 250);

// ----- every phone: show the room
function myRec() { return view?.players.find(p => p.pid === me.pid); }
function nameOf(pid) { return view?.players.find(p => p.pid === pid)?.name || '?'; }
function onRoom(s) {
  const prev = view; view = s; viewAt = performance.now();
  vision.setRoster(s.players.map(p => ({ pid: p.pid, lab: p.lab, marker: p.marker, team: p.team })), me.pid, { recog: s.settings.recog, tol: s.settings.tol });
  const mine = myRec(); if (mine && mine.marker !== me.marker) { me.marker = mine.marker; store.set('marker', me.marker); }
  if (s.phase === 'play' && (prev?.phase !== 'play' || screen !== 'game')) {
    if (screen !== 'game' && !entering && screen !== 'scan' && screen !== 'arsenal') enterGame();
    if (prev?.phase !== 'play') store.set('roster', s.players.map(p => ({ pid: p.pid, name: p.name, lab: p.lab, marker: p.marker, team: p.team })));
  }
  if (s.phase === 'end' && prev?.phase !== 'end') { endGame(); show('end'); }
  if (s.phase === 'lobby' && (screen === 'end' || screen === 'game')) { endGame(); show('lobby'); }
  if (screen === 'lobby') renderLobby();
  if (screen === 'end') renderEnd();
  if (screen === 'game') syncSelf(prev);
}

// ---------------------------------------------------------------- lobby
onShow.lobby = renderLobby;
function renderLobby() {
  const s = view, host = role === 'host';
  $('#lobby-code').textContent = s?.code || net.code || '····';
  $('#host-settings').style.display = host ? '' : 'none';
  $('#guest-wait').style.display = host ? 'none' : '';
  $('#b-start').style.display = host ? '' : 'none';
  $('#lobby-weapon').textContent = WPN[me.weapon].name;
  if (!s) { $('#players').innerHTML = '<li>Spajam se…</li>'; return; }
  const teams = s.settings.mode === 'teams', mk = s.settings.recog !== 'color';
  $('#players').innerHTML = s.players.map(p => `<li class="${teams ? 't' + p.team : ''} ${p.online ? '' : 'off'}">
    <span class="swatch" style="background:${p.lab ? labCss(p.lab) : ''}"></span>
    <span class="nm">${esc(p.name)}${p.pid === me.pid ? ' (ti)' : ''}<small>${p.lab ? colorName(p.lab) : 'majica nije skenirana'} · ${esc(WPN[p.weapon]?.name || '')}</small></span>
    ${mk ? `<button class="chip" data-mk="${p.pid}" aria-label="Broj znaka">#${p.marker ?? '-'}</button>` : ''}
    ${teams ? `<button class="chip t${p.team}" data-tm="${p.pid}">${TEAM[p.team]}</button>` : ''}</li>`).join('');
  $$('[data-tm]').forEach(b => b.onclick = () => {
    if (!host) return toast('Timove raspoređuje host');
    const p = R.players[b.dataset.tm]; if (p) { p.team = 1 - p.team; pushRoom(); }
  });
  $$('[data-mk]').forEach(b => b.onclick = () => {
    const pid = b.dataset.mk; if (pid !== me.pid && !host) return toast('Svako mijenja svoj broj');
    const cur = s.players.find(p => p.pid === pid)?.marker || 0;
    const used = new Set(s.players.filter(p => p.pid !== pid).map(p => p.marker));
    let n = cur; for (let i = 0; i < MARKERS; i++) { n = n % MARKERS + 1; if (!used.has(n)) break; }
    if (pid === me.pid) { me.marker = n; store.set('marker', n); sendProfile(); }
    else if (host) { R.players[pid].marker = n; pushRoom(); }
  });
  // settings
  $$('#host-settings .seg').forEach(seg => {
    const k = seg.dataset.set;
    $$('button', seg).forEach(b => { b.classList.toggle('on', String(s.settings[k]) === b.dataset.v); b.onclick = () => setSetting(k, b.dataset.v); });
  });
  $('#set-tol').value = s.settings.tol; $('#tol-v').textContent = s.settings.tol;
  // warnings
  const w = [], ps = s.players;
  if (s.settings.recog !== 'marker') {
    const miss = ps.filter(p => !p.lab).map(p => p.name);
    if (miss.length) w.push('Majicu nisu skenirali: ' + miss.join(', ') + '.');
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i], b = ps[j];
      if (a.lab && b.lab && labDist(a.lab, b.lab) < s.settings.tol * 1.2 && !(teams && a.team === b.team))
        w.push(`${a.name} i ${b.name} imaju slične majice. Promijenite majicu ili igrajte sa znakovima.`);
    }
  }
  if (mk) w.push('Svako zalijepi isprintani znak sa svojim brojem na prsa i leđa.');
  $('#lobby-warn').textContent = w.join(' ');
}
function setSetting(k, v) {
  if (role !== 'host') return;
  R.settings[k] = k === 'mode' || k === 'recog' ? v : Number(v);
  if (k === 'mode' && v === 'teams') { let i = 0; Object.values(R.players).forEach(p => p.team = i++ % 2); }
  pushRoom();
}
$('#set-tol').oninput = e => { $('#tol-v').textContent = e.target.value; };
$('#set-tol').onchange = e => setSetting('tol', e.target.value);
$('#b-start').onclick = async () => {
  if (role !== 'host') return;
  if (Object.keys(R.players).length < 2) toast('Sam si u sobi — možeš probati, ali treba barem još jedan igrač', 3000);
  if (!(await ensureVision())) return;
  startMatch();
};
$('#b-leave').onclick = leaveRoom;
$('#b-share').onclick = async () => {
  const code = view?.code || net.code, url = location.origin + location.pathname + '#' + code;
  try { if (navigator.share) await navigator.share({ title: 'FOTON', text: 'Uđi u moju FOTON sobu: ' + code, url }); else { await navigator.clipboard.writeText(url); toast('Link kopiran'); } }
  catch { try { await navigator.clipboard.writeText(url); toast('Link kopiran'); } catch { toast('Kod sobe: ' + code); } }
};
$('#b-myweapon').onclick = () => openArsenal('lobby');
$('#b-rescan').onclick = () => openScan('lobby');

// ---------------------------------------------------------------- the match
let vm = null, G = null, wakeLock = null, entering = false;
const DET_MS = 66;

function secondary() { return me.weapon === 'deagle' ? 'badger' : 'deagle'; }
async function enterGame(solo = false) {
  if (entering) return; entering = true;
  try { await enterGame2(solo); } finally { entering = false; }
}
async function enterGame2(solo) {
  if (!(await ensureVision())) return;
  show('game');
  try { await startCam($('#cam'), 'environment'); } catch (e) { camError(e); }
  vision.setVideo($('#cam'));
  if (!vm) vm = new ViewModel($('#vm')); else vm.resize();
  G = {
    solo, slot: 0, slots: [me.weapon, secondary()], mags: {}, reload: null, nextShot: 0, firing: false, ads: false,
    last: performance.now(), lastDet: 0, alive: true, debug: solo, hits: 0, shots: 0, lastBeep: -1, nextW: null
  };
  WEAPONS.forEach(w => G.mags[w.id] = w.mag);
  await setWeapon(G.slots[0]);
  $('#dead').classList.remove('on'); $('#scope').classList.remove('on'); $('#feed').innerHTML = '';
  $('#skel').style.display = G.debug ? '' : 'none';
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {}
  requestAnimationFrame(gameLoop);
  if (!solo) syncSelf(null);
}
function endGame() {
  if (screen === 'game' || G) { stopCam(); G = null; try { wakeLock?.release(); } catch {} wakeLock = null; }
}
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible' && G) { try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {} }
});

function curW() { return WPN[G.slots[G.slot]]; }
async function setWeapon(id) {
  G.reload = null; G.ads = false; applyAds();
  await vm.setWeapon(WPN[id]);
  vm.cancelReload(); updateAmmo();
}
function switchWeapon() {
  if (!G) return; G.slot = 1 - G.slot; G.nextShot = performance.now() + 450;
  sfx.click(1200, 0.3, 0.05); setWeapon(G.slots[G.slot]);
}
function applyAds() {
  if (!G) return; const w = curW(), z = G.ads ? w.zoom : 1;
  $('#cam').style.transform = z > 1 ? `scale(${z})` : '';
  $('#cam').style.transition = 'transform .15s';
  $('#scope').classList.toggle('on', G.ads && !!w.scope);
  $('#b-ads').classList.toggle('on', G.ads);
  vm?.setAds(G.ads);
}
function updateAmmo() {
  if (!G) return; const w = curW();
  $('#ammo-mag').textContent = G.mags[w.id] + ' / ' + w.mag; $('#ammo-wpn').textContent = w.name;
}
function startReload() {
  const w = curW(); if (!G || G.reload || G.mags[w.id] >= w.mag) return;
  if (w.scope && G.ads) { G.ads = false; applyAds(); }
  const dur = w.shells ? w.reload : w.reload;
  G.reload = { w: w.id, t0: performance.now(), dur: dur * 1000 };
  vm.reload(w.shells ? w.reload * 0.9 : w.reload); sfx.reload(w);
  $('#reload-ring').classList.add('on');
}
function finishReloadStep(t) {
  const R0 = G.reload; if (!R0) return;
  const p = (t - R0.t0) / R0.dur;
  $('#reload-arc').style.strokeDashoffset = String(176 * (1 - Math.min(1, p)));
  if (p < 1) return;
  const w = WPN[R0.w];
  if (w.shells) {
    G.mags[w.id] = Math.min(w.mag, G.mags[w.id] + 1); updateAmmo();
    if (G.mags[w.id] < w.mag) { G.reload = { w: w.id, t0: t, dur: w.reload * 1000 }; vm.reload(w.reload * 0.9); sfx.reload(w); return; }
    sfx.pump();
  } else { G.mags[w.id] = w.mag; updateAmmo(); }
  G.reload = null; $('#reload-ring').classList.remove('on');
}

function canShoot() {
  if (!G) return false;
  if (G.solo) return true;
  const r = myRec(); if (!view || view.phase !== 'play' || !r || !r.alive) return false;
  return goLeft() <= 0;
}
function goLeft() { return view ? view.goIn - (performance.now() - viewAt) : 0; }

function tryFire(t) {
  if (!canShoot()) return;
  const w = curW();
  if (t < G.nextShot) return;
  if (G.reload) {
    if (w.shells && G.mags[w.id] > 0) { G.reload = null; vm.cancelReload(); $('#reload-ring').classList.remove('on'); }
    else return;
  }
  if (G.mags[w.id] <= 0) { sfx.empty(); G.nextShot = t + 300; startReload(); return; }
  G.mags[w.id]--; G.shots++; G.nextShot = t + 1000 / w.rps;
  sfx.shot(w.sound); vm.fire(); updateAmmo();
  if (w.pump) sfx.pump(); if (w.bolt) sfx.bolt();
  const x = $('#xhair'); x.classList.add('kick'); setTimeout(() => x.classList.remove('kick'), 90);
  shotAt(vision.current(), w);
  if (G.mags[w.id] === 0) setTimeout(() => { if (G && curW() === w && G.mags[w.id] === 0) startReload(); }, 350);
}

function shotAt(tg, w) {
  if (!tg) return;
  if (G.solo) {
    const dmg = damage(w, tg.zone, tg.size); G.hits++;
    hitMarker(false, dmg, tg.zone === 'head'); sfx.hit(tg.zone === 'head'); return;
  }
  if (tg.id == null) { flashLabel('?'); sfx.unknown(); return; }
  const target = view.players.find(p => p.pid === tg.id); if (!target) return;
  if (view.settings.mode === 'teams' && target.team === myRec()?.team) { flashLabel('TIM — ne pucaj'); return; }
  if (!target.alive) return;
  const m = { t: 'shot', target: tg.id, zone: tg.zone, w: w.id, size: tg.size };
  if (role === 'host') applyShot(me.pid, m); else net.toHost(m);
  hitMarker(false, damage(w, tg.zone, tg.size), tg.zone === 'head'); sfx.hit(tg.zone === 'head');
}

let hmT = 0;
function hitMarker(kill, dmg, head) {
  const h = $('#hitmark'); h.classList.add('on'); h.classList.toggle('kill', !!kill);
  clearTimeout(hmT); hmT = setTimeout(() => h.classList.remove('on'), 140);
  if (dmg != null) {
    const d = $('#dmgnum'); d.textContent = (head ? 'GLAVA ' : '') + dmg; d.style.color = head ? 'var(--acc)' : '#fff';
    d.classList.remove('on'); void d.offsetWidth; d.classList.add('on');
  }
}
let flT = 0;
function flashLabel(s) { const l = $('#xh-label'); l.textContent = s; l.dataset.hold = '1'; clearTimeout(flT); flT = setTimeout(() => delete l.dataset.hold, 700); }

function onEvent(e) {
  if (e.type !== 'hit') return;
  if (e.to === me.pid) {
    sfx.hurt(); try { navigator.vibrate?.(e.killed ? [80, 60, 160] : 60); } catch {}
    const d = $('#dmg'); d.style.transition = 'none'; d.style.opacity = '1'; void d.offsetWidth; d.style.transition = ''; d.style.opacity = '0';
    if (e.killed) sfx.dead();
  }
  if (e.by === me.pid) { if (e.killed) { hitMarker(true); sfx.kill(); } }
  if (e.killed) {
    const f = document.createElement('div');
    f.innerHTML = `<b class="k">${esc(nameOf(e.by))}</b> ${esc(WPN[e.w]?.name || '')}${e.zone === 'head' ? ' · glava' : ''} → <b>${esc(nameOf(e.to))}</b>`;
    $('#feed').prepend(f); setTimeout(() => f.remove(), 5200);
  }
}

// my own HP / death / respawn, from the host's snapshot
function syncSelf(prev) {
  if (!G || G.solo) return;
  const r = myRec(); if (!r) return;
  const was = prev?.players.find(p => p.pid === me.pid);
  $('#hp-num').textContent = r.hp; $('#hp-fill').style.width = r.hp + '%';
  $('#hp-fill').style.background = r.hp > 50 ? 'var(--ok)' : r.hp > 25 ? 'var(--warn)' : 'var(--red)';
  if (!r.alive) {
    if (!$('#dead').classList.contains('on')) {
      $('#dead').classList.add('on'); G.firing = false; G.ads = false; applyAds();
      $('#dead-by').textContent = nameOf(r.by); $('#dead-how').textContent = r.byW ? 'oružje: ' + WPN[r.byW].name : '';
      G.nextW = null; $('#b-dead-wpn').textContent = 'Sljedeće oružje: ' + WPN[me.weapon].name;
    }
  } else if ($('#dead').classList.contains('on') || (was && !was.alive)) {
    $('#dead').classList.remove('on'); sfx.spawn();
    WEAPONS.forEach(w => G.mags[w.id] = w.mag);
    if (G.nextW) { me.weapon = G.nextW; store.set('weapon', me.weapon); sendProfile(); G.slots = [me.weapon, secondary()]; G.slot = 0; setWeapon(me.weapon); }
    updateAmmo();
  }
}
$('#b-dead-wpn').onclick = () => {
  if (!G) return;
  const i = WEAPONS.findIndex(w => w.id === (G.nextW || me.weapon)), n = WEAPONS[(i + 1) % WEAPONS.length];
  G.nextW = n.id; $('#b-dead-wpn').textContent = 'Sljedeće oružje: ' + n.name; loadGun(n);
};

function gameLoop(t) {
  if (screen !== 'game' || !G) return;
  const dt = Math.min(0.05, (t - G.last) / 1000); G.last = t;
  if (t - G.lastDet >= DET_MS) {
    G.lastDet = t;
    const w = curW();
    const L = vision.detect(G.ads ? w.zoom : 1, w.spread);
    updateXhair();
    if (G.debug) drawBodies($('#skel'), L, G.ads ? w.zoom : 1, null, true);
  }
  if (G.firing && curW().auto) tryFire(t);
  finishReloadStep(t);
  vm.update(dt, vision.ambient); vm.render();
  hudTick();
  requestAnimationFrame(gameLoop);
}

function updateXhair() {
  const tg = vision.current(), x = $('#xhair'), l = $('#xh-label');
  let cls = '', txt = '';
  if (tg) {
    if (G.solo) {
      const p = tg.id && (store.get('roster', []).find(r => r.pid === tg.id) || (tg.id === me.pid ? { name: me.name + ' (ti)' } : null));
      cls = p ? 'enemy' : 'unk';
      txt = (p ? p.name : 'osoba') + (tg.zone === 'head' ? ' · glava' : tg.zone === 'limb' ? ' · ruka/noga' : '') +
        (tg.lab ? ' · ' + colorName(tg.lab) + (tg.d != null ? ' Δ' + Math.round(tg.d) : '') : '') + (tg.marker ? ' · znak #' + tg.marker : '');
    } else if (tg.id) {
      const p = view?.players.find(p => p.pid === tg.id);
      const mate = view?.settings.mode === 'teams' && p && p.team === myRec()?.team;
      cls = mate ? 'mate' : 'enemy'; txt = p ? p.name + (tg.zone === 'head' ? ' · glava' : '') : '';
    } else { cls = 'unk'; txt = '?'; }
  }
  x.className = cls + (x.classList.contains('kick') ? ' kick' : '');
  if (!l.dataset.hold) l.textContent = txt;
}

function hudTick() {
  const tm = $('#hud-timer');
  if (G.solo) { tm.textContent = 'TRENING'; $('#hud-score').innerHTML = `<span>Pogoci ${G.hits} / ${G.shots}</span>`; return; }
  if (!view) return;
  const el = performance.now() - viewAt, go = view.goIn - el;
  if (view.phase === 'play' && go > 0) {
    const s = Math.ceil(go / 1000); $('#center-msg').textContent = s;
    if (s !== G.lastBeep) { G.lastBeep = s; sfx.beep(false); }
  } else if (G.lastBeep !== 0 && view.phase === 'play') { G.lastBeep = 0; $('#center-msg').textContent = 'KRENI!'; sfx.beep(true); setTimeout(() => { if ($('#center-msg').textContent === 'KRENI!') $('#center-msg').textContent = ''; }, 900); }
  tm.textContent = fmtTime(view.remain - el);
  const r = myRec();
  if (r && !r.alive) $('#dead-cnt').textContent = Math.max(0, Math.ceil((r.respIn - el) / 1000));
  $('#prot').classList.toggle('on', !!(r && r.alive && r.protIn - el > 0 && go <= 0));
  const key = view.players.map(p => p.k + ':' + p.d + ':' + p.team).join() + view.settings.mode;
  if (key !== G.scoreKey) {
    G.scoreKey = key;
    if (view.settings.mode === 'teams') {
      const t = [0, 0]; view.players.forEach(p => t[p.team] += p.k);
      $('#hud-score').innerHTML = `<span style="color:#ff8b8b">${TEAM[0]} ${t[0]}</span><span style="color:#8fbaff">${TEAM[1]} ${t[1]}</span>`;
    } else {
      $('#hud-score').innerHTML = [...view.players].sort((a, b) => b.k - a.k).slice(0, 4)
        .map(p => `<span class="${p.pid === me.pid ? 'me' : ''}">${esc(p.name)} ${p.k}</span>`).join('');
    }
  }
}

// controls
function bindFire(btn) {
  btn.addEventListener('pointerdown', e => {
    e.preventDefault(); sfx.unlock(); if (!G) return;
    try { btn.setPointerCapture(e.pointerId); } catch {} btn.classList.add('down');
    G.firing = true; tryFire(performance.now());
  });
  const up = () => { btn.classList.remove('down'); if (G) G.firing = false; };
  btn.addEventListener('pointerup', up); btn.addEventListener('pointercancel', up); btn.addEventListener('lostpointercapture', up);
}
bindFire($('#b-fire')); bindFire($('#b-fire2'));
$('#b-reload').onclick = () => startReload();
$('#b-ads').onclick = () => { if (!G) return; G.ads = !G.ads; applyAds(); if (curW().scope) sfx.click(900, 0.2, 0.04); };
$('#b-switch').onclick = switchWeapon;
$('#b-menu').onclick = () => {
  if (!G) return;
  modal(`<h3>Meni</h3><div style="display:flex;flex-direction:column;gap:10px">
    <button class="btn ghost" id="m-dbg">${G.debug ? 'Sakrij' : 'Prikaži'} kostur (provjera prepoznavanja)</button>
    <button class="btn ghost" id="m-q">Prepoznavanje: ${me.quality === 'lite' ? 'brže' : 'preciznije'} (promijeni)</button>
    <button class="btn" id="m-quit">${G.solo ? 'Izađi iz treninga' : role === 'host' ? 'Završi meč za sve' : 'Napusti meč'}</button></div>`);
  $('#m-dbg').onclick = () => { G.debug = !G.debug; $('#skel').style.display = G.debug ? '' : 'none'; $('#modal').classList.remove('on'); };
  $('#m-q').onclick = async () => {
    me.quality = me.quality === 'lite' ? 'full' : 'lite'; store.set('quality', me.quality); $('#modal').classList.remove('on');
    await ensureVision(); vision.setVideo($('#cam'));
  };
  $('#m-quit').onclick = () => {
    $('#modal').classList.remove('on');
    if (G.solo) { endGame(); role = null; show('home'); }
    else if (role === 'host') endMatch();
    else leaveRoom();
  };
};
// phone rotation makes the gun lag behind a little
let lastOri = null;
addEventListener('deviceorientation', e => {
  if (!vm || screen !== 'game' || e.alpha == null) { lastOri = null; return; }
  if (lastOri) {
    let da = e.alpha - lastOri.a; if (da > 180) da -= 360; if (da < -180) da += 360;
    const db = e.beta - lastOri.b;
    if (Math.abs(da) < 20 && Math.abs(db) < 20) vm.addSway(da * Math.PI / 180, db * Math.PI / 180);
  }
  lastOri = { a: e.alpha, b: e.beta };
});

// ---------------------------------------------------------------- training (one phone, no room)
async function startTraining() {
  role = 'solo'; view = null;
  const roster = store.get('roster', []).filter(p => p.pid !== me.pid);
  roster.push({ pid: me.pid, name: me.name, lab: me.lab, marker: me.marker });
  vision.setRoster(roster, me.pid, { recog: 'both', tol: 24, allowSelf: true });
  await enterGame(true);
  if (!G) return;
  $('#hp-num').textContent = '100'; $('#hp-fill').style.width = '100%';
  toast('Trening: nišani na bilo koga. Kostur pokazuje šta kamera vidi.', 3500);
}

// ---------------------------------------------------------------- end screen
onShow.end = renderEnd;
function renderEnd() {
  if (!view?.results) return;
  const by = Object.fromEntries(view.players.map(p => [p.pid, p]));
  const order = view.results.order.map(id => by[id]).filter(Boolean);
  $('#end-title').textContent = view.results.title;
  const pod = [order[1], order[0], order[2]], hgt = [70, 100, 50];
  $('#podium').innerHTML = pod.map((p, i) => p ? `<div style="height:${hgt[i]}%;border-top:4px solid ${p.lab ? labCss(p.lab) : 'var(--line)'}"><em>${[2, 1, 3][i]}</em><b>${esc(p.name)}</b><small>${p.k} elim.</small></div>` : '<div style="visibility:hidden"></div>').join('');
  $('#end-table').innerHTML = '<tr><th>Igrač</th><th>Elim.</th><th>Smrti</th><th>Glava</th><th>Šteta</th></tr>' +
    order.map(p => `<tr><td>${esc(p.name)}</td><td>${p.k}</td><td>${p.d}</td><td>${p.hs}</td><td>${p.dmg}</td></tr>`).join('');
  $('#b-again').textContent = role === 'host' ? 'Nova runda (nazad u sobu)' : 'Nazad u sobu';
}
$('#b-again').onclick = () => {
  if (role === 'host') { R.phase = 'lobby'; R.results = null; Object.values(R.players).forEach(p => { if (!p.online) delete R.players[p.pid]; }); pushRoom(); }
  show('lobby');
};
$('#b-home').onclick = leaveRoom;

// ---------------------------------------------------------------- body overlay (scan screen and debug)
function drawBodies(cv, L, dispZoom = 1, focus = null, showCenter = false) {
  const ctx = cv.getContext('2d'), Ws = cv.clientWidth, Hs = cv.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
  if (cv.width !== Math.round(Ws * dpr)) { cv.width = Math.round(Ws * dpr); cv.height = Math.round(Hs * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, Ws, Hs);
  if (!L) return;
  const c = L.crop, sc = Math.max(Ws / c.vw, Hs / c.vh) * dispZoom;
  const M = p => [((c.sx + p.x / c.s) - c.vw / 2) * sc + Ws / 2, ((c.sy + p.y / c.s) - c.vh / 2) * sc + Hs / 2];
  for (const b of L.bodies) {
    const hit = L.target && L.target.body === b;
    ctx.strokeStyle = hit ? '#ff5a1f' : b === focus ? '#46d68c' : '#ffffffb0'; ctx.lineWidth = 3;
    ctx.beginPath();
    for (const [i, j] of BONES) { if (!b.P[i].ok || !b.P[j].ok) continue; const [x1, y1] = M(b.P[i]), [x2, y2] = M(b.P[j]); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); }
    ctx.stroke();
    if (b.torso) { ctx.beginPath(); b.torso.forEach((p, i) => { const [x, y] = M(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath(); ctx.lineWidth = 1.5; ctx.stroke(); }
    if (b.head) { const [x, y] = M(b.head); ctx.beginPath(); ctx.arc(x, y, b.head.r / c.s * sc, 0, 7); ctx.stroke(); }
  }
  if (showCenter) { ctx.fillStyle = '#ff5a1f'; ctx.fillRect(Ws / 2 - 2, Hs / 2 - 2, 4, 4); }
}

// ---------------------------------------------------------------- start
const hash = location.hash.slice(1).toUpperCase();
if (/^[A-Z]{4}$/.test(hash)) { $('#in-code').value = hash; setTimeout(() => toast('Upiši ime i klikni „Uđi u sobu”', 3500), 400); }
show('home');
if (!store.get('seenHelp')) { store.set('seenHelp', 1); setTimeout(() => modal(HELP), 600); }
[me.weapon, secondary()].forEach(id => loadGun(WPN[id]));

// test hook (only with ?test in the address)
if (new URLSearchParams(location.search).has('test')) window.__foton = { me, net, vision, applyShot, get view() { return view; }, get G() { return G; }, get R() { return R; }, get role() { return role; }, get vm() { return vm; }, async setW(id) { G.slots[G.slot] = id; await setWeapon(id); } };
