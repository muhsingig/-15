// Smart lights in the room follow the album's colours and pulse with the music
// (what the Lumn app does in the reel). Everything stays on your own Wi-Fi:
//   WiZ     UDP port 38899, no account (most WiZ bulbs sold in India)
//   Govee   "LAN control" (switch it on per light in the Govee app), UDP 4001/4002/4003
//   Hue     the Hue Bridge's local API, after pressing its link button once
const dgram = require('dgram');
const os = require('os');
const http = require('http');

const WIZ_PORT = 38899;
const GOVEE_SCAN = { addr: '239.255.255.250', port: 4001 }, GOVEE_REPLY = 4002, GOVEE_CTRL = 4003;

// broadcast addresses of this PC's networks (plus the general one)
function broadcasts() {
  const out = new Set(['255.255.255.255']);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      const ip = a.address.split('.').map(Number), mask = a.netmask.split('.').map(Number);
      out.add(ip.map((v, i) => (v & mask[i]) | (~mask[i] & 255)).join('.'));
    }
  }
  return [...out];
}

// resolves to null if the port can't be opened (e.g. the Govee app already holds it)
function udpSocket(port) {
  return new Promise((resolve) => {
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    let bound = false;
    s.on('error', () => { if (!bound) { try { s.close(); } catch {} resolve(null); } });
    s.bind(port || 0, () => { bound = true; try { s.setBroadcast(true); } catch {} resolve(s); });
  });
}

// ---------- discovery ----------
async function findWiz(ms = 2500) {
  const s = await udpSocket();
  if (!s) return [];
  const found = new Map();
  s.on('message', (buf, rinfo) => {
    try {
      const j = JSON.parse(buf.toString());
      if (j.method === 'getPilot' && j.result) found.set(rinfo.address, { type: 'wiz', ip: rinfo.address, id: j.result.mac || rinfo.address });
    } catch {}
  });
  const msg = Buffer.from(JSON.stringify({ method: 'getPilot', params: {} }));
  for (let k = 0; k < 3; k++) {
    for (const b of broadcasts()) s.send(msg, WIZ_PORT, b, () => {});
    await new Promise((r) => setTimeout(r, ms / 3));
  }
  s.close();
  return [...found.values()];
}

async function findGovee(ms = 2500) {
  const found = new Map();
  const listen = await udpSocket(GOVEE_REPLY);
  if (!listen) return [];
  listen.on('message', (buf, rinfo) => {
    try {
      const j = JSON.parse(buf.toString());
      const d = j.msg && j.msg.data;
      if (j.msg && j.msg.cmd === 'scan' && d) found.set(d.ip || rinfo.address, { type: 'govee', ip: d.ip || rinfo.address, id: d.device || rinfo.address, sku: d.sku });
    } catch {}
  });
  const s = await udpSocket();
  const msg = Buffer.from(JSON.stringify({ msg: { cmd: 'scan', data: { account_topic: 'reserve' } } }));
  if (s) { try { s.send(msg, GOVEE_SCAN.port, GOVEE_SCAN.addr, () => {}); } catch {} }
  await new Promise((r) => setTimeout(r, ms));
  if (s) s.close();
  listen.close();
  return [...found.values()];
}

function httpJson(method, url, body, ms = 4000) {
  return new Promise((resolve) => {
    const u = new URL(url);
    const req = http.request({ method, hostname: u.hostname, port: u.port || 80, path: u.pathname, timeout: ms,
      headers: body ? { 'content-type': 'application/json' } : {} }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => { try { resolve(JSON.parse(data)); } catch { resolve(null); } });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

// Hue bridges announce themselves at Philips' discovery service (only the bridge list is fetched).
async function findHueBridges() {
  try {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch('https://discovery.meethue.com/', { signal: ctrl.signal }); clearTimeout(t);
    const list = await res.json();
    return (list || []).map((b) => b.internalipaddress).filter(Boolean);
  } catch { return []; }
}

// Call while the user has just pressed the bridge's round link button.
async function pairHue(ip) {
  const r = await httpJson('POST', `http://${ip}/api`, { devicetype: 'afterglow#pc' });
  const ok = Array.isArray(r) && r[0] && r[0].success;
  if (!ok) return { ok: false, error: (r && r[0] && r[0].error && r[0].error.description) || 'no answer from the bridge' };
  const user = r[0].success.username;
  const lights = await httpJson('GET', `http://${ip}/api/${user}/lights`);
  const ids = lights ? Object.keys(lights).filter((id) => lights[id].state && 'xy' in lights[id].state) : [];
  return { ok: true, hue: { ip, user, lights: ids } };
}

// ---------- colour helpers ----------
function vivid([r, g, b]) {
  // album palettes can be dusty; lights look better saturated, brightness comes separately
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max < 8) return [255, 140, 60];
  const s = max ? (max - min) / max : 0;
  const boost = s < 0.55 ? 0.55 / Math.max(s, 0.05) : 1;
  const out = [r, g, b].map((v) => max - (max - v) * Math.min(boost, 4));
  const k = 255 / Math.max(...out, 1);
  return out.map((v) => Math.max(0, Math.min(255, Math.round(v * k))));
}
function rgbToXy([r, g, b]) {
  const lin = (c) => { c /= 255; return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92; };
  const R = lin(r), G = lin(g), B = lin(b);
  const X = R * 0.664511 + G * 0.154324 + B * 0.162028;
  const Y = R * 0.283881 + G * 0.668433 + B * 0.047685;
  const Z = R * 0.000088 + G * 0.07231 + B * 0.986039;
  const sum = X + Y + Z || 1;
  return [+(X / sum).toFixed(4), +(Y / sum).toFixed(4)];
}

// ---------- the sync loop ----------
function createLights({ getSettings, getGlowState, log = () => {} }) {
  let sock = null, timer = null, tickN = 0;
  const last = new Map(); // device key -> last command sent, to skip repeats

  async function send() {
    const s = getSettings();
    const cfg = s.lights || {};
    if (!s.lightsSync) return;
    const st = getGlowState();
    if (!st || !st.colors || !st.colors.length) return;
    // nothing playing: leave the lights as they are instead of dimming the room to black
    if ((st.shown || 0) < 0.1) return;
    if (!sock) sock = await udpSocket();
    if (!sock) return;
    const devices = [...(cfg.wiz || []).map((ip) => ({ type: 'wiz', ip })), ...(cfg.govee || []).map((ip) => ({ type: 'govee', ip }))];
    const hue = cfg.hue && cfg.hue.user ? cfg.hue : null;
    const level = Math.max(0, Math.min(1, st.level || 0));
    const presence = Math.max(0.4, Math.min(1, st.shown || 0)); // paused: softer, not off
    const bright = Math.round((22 + level * 78) * presence); // percent
    tickN++;

    devices.forEach((d, i) => {
      const [r, g, b] = vivid(st.colors[i % st.colors.length]);
      const key = `${d.type}:${d.ip}`;
      const sig = `${r},${g},${b},${bright}`;
      if (last.get(key) === sig) return;
      last.set(key, sig);
      if (d.type === 'wiz') {
        const m = { id: 1, method: 'setPilot', params: { r, g, b, dimming: Math.max(10, bright) } };
        sock.send(Buffer.from(JSON.stringify(m)), WIZ_PORT, d.ip);
      } else {
        sock.send(Buffer.from(JSON.stringify({ msg: { cmd: 'colorwc', data: { color: { r, g, b }, colorTemInKelvin: 0 } } })), GOVEE_CTRL, d.ip);
        sock.send(Buffer.from(JSON.stringify({ msg: { cmd: 'brightness', data: { value: Math.max(1, bright) } } })), GOVEE_CTRL, d.ip);
      }
    });

    // Hue bridges take ~10 commands a second in total, so lights are updated in turn.
    if (hue && hue.lights && hue.lights.length && tickN % 2 === 0) {
      const n = hue.lights.length;
      const i = (tickN / 2) % n;
      const id = hue.lights[i];
      const color = vivid(st.colors[i % st.colors.length]);
      httpJson('PUT', `http://${hue.ip}/api/${hue.user}/lights/${id}/state`,
        { on: true, xy: rgbToXy(color), bri: Math.max(1, Math.round(bright * 2.54)), transitiontime: 2 }, 1500);
    }
  }

  function start() {
    if (timer) return;
    timer = setInterval(() => { send().catch((e) => log(`[lights] ${e.message}`)); }, 110);
  }
  function stop() { clearInterval(timer); timer = null; last.clear(); }

  async function discover() {
    const [wiz, govee, bridges] = await Promise.all([findWiz(), findGovee(), findHueBridges()]);
    return { wiz, govee, bridges };
  }

  return { start, stop, discover, pairHue };
}

module.exports = { createLights, findWiz, findGovee, vivid, rgbToXy };
