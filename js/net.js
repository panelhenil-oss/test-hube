// Phone-to-phone connection with PeerJS (WebRTC). The host's phone is the server: every other
// phone connects to it with the 4-letter room code. No server of our own is needed.
import { Emitter } from './util.js';

const PREFIX = 'foton-lasertag-v1-';
const qp = new URLSearchParams(location.search).get('peer');   // test hook: ?peer=localhost:9000 for a local PeerServer
const OPTS = {
  debug: 1,
  ...(qp ? { host: qp.split(':')[0], port: Number(qp.split(':')[1] || 9000), path: '/', secure: false } : {}),
  config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }, { urls: 'stun:global.stun.twilio.com:3478' }] }
};

export class Net extends Emitter {
  constructor() { super(); this.peer = null; this.isHost = false; this.conns = new Map(); this.hostConn = null; this.code = null; }

  host(code) {
    this.close();
    return new Promise((res, rej) => {
      const p = new Peer(PREFIX + code.toLowerCase(), OPTS);
      let opened = false;
      p.on('open', () => { opened = true; this.peer = p; this.isHost = true; this.code = code; res(code); });
      p.on('connection', c => this._accept(c));
      p.on('error', e => { if (!opened) { try { p.destroy(); } catch {} rej(e); } else this.emit('error', e); });
      p.on('disconnected', () => { if (!p.destroyed) setTimeout(() => { try { p.reconnect(); } catch {} }, 1000); });
    });
  }

  _accept(c) {
    c.on('open', () => this.conns.set(c.peer, c));
    c.on('data', d => this.emit('msg', d, c.peer));
    c.on('close', () => { this.conns.delete(c.peer); this.emit('left', c.peer); });
    c.on('error', () => {});
  }

  join(code) {
    this.close();
    return new Promise((res, rej) => {
      const p = new Peer(OPTS); this.peer = p;
      let done = false;
      const fail = e => { if (!done) { done = true; rej(e); } };
      const to = setTimeout(() => fail(new Error('timeout')), 15000);
      p.on('open', () => {
        const c = p.connect(PREFIX + code.toLowerCase(), { reliable: true });
        c.on('open', () => { done = true; clearTimeout(to); this.hostConn = c; this.code = code; res(); });
        c.on('data', d => this.emit('msg', d, 'host'));
        c.on('close', () => { if (done) this.emit('hostlost'); });
        c.on('error', fail);
      });
      p.on('error', e => { if (!done) { clearTimeout(to); fail(e); } else this.emit('error', e); });
      p.on('disconnected', () => { if (!p.destroyed) setTimeout(() => { try { p.reconnect(); } catch {} }, 1000); });
    });
  }

  send(peerId, msg) { const c = this.conns.get(peerId); if (c && c.open) c.send(msg); }
  broadcast(msg) { for (const c of this.conns.values()) if (c.open) c.send(msg); }
  toHost(msg) { if (this.hostConn && this.hostConn.open) this.hostConn.send(msg); }

  close() {
    try { this.peer && this.peer.destroy(); } catch {}
    this.peer = null; this.isHost = false; this.conns.clear(); this.hostConn = null; this.code = null;
  }
}
