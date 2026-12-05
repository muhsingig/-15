// Phone (or tablet, or any browser) as a second screen: a small web server on your own
// Wi-Fi that serves the same lyrics / lock-screen page and streams the song, lyrics and
// music level to it. A secret code in the link keeps other people on the network out.
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm', '.tflite': 'application/octet-stream', '.binarypb': 'application/octet-stream',
  '.data': 'application/octet-stream', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json'
};
// only the stage page, the shared scripts and the depth model are served
const ROOTS = [['/stage/', 'stage'], ['/shared/', 'shared']];
const LOCAL_KEYS = ['layout', 'lockStyle']; // each screen picks these for itself
const SETTABLE = ['lockLyrics', 'lockDepth', 'lockMotion', 'lyricsScript', 'lyricsOffsetMs', 'lyricsMeaning', 'glow'];

function lanAddress() {
  const all = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) all.push({ name, ip: a.address });
  }
  // a home router's address beats virtual adapters (VPN, WSL, Hyper-V)
  const score = (a) => (/^192\.168\./.test(a.ip) ? 3 : /^10\./.test(a.ip) ? 2 : /^172\.(1[6-9]|2\d|3[01])\./.test(a.ip) ? 1 : 0)
    - (/vEthernet|VirtualBox|VMware|WSL|Hyper-V|Loopback|Tailscale|ZeroTier/i.test(a.name) ? 5 : 0);
  all.sort((a, b) => score(b) - score(a));
  return all[0] ? all[0].ip : '127.0.0.1';
}

function createRemote({ srcDir, mediapipeDir, getState, onMedia, onSet, log = () => {} }) {
  let server = null, port = 0, token = '';
  const clients = new Set();

  const cookieToken = (req) => {
    const m = /(?:^|;\s*)ag=([a-f0-9]+)/.exec(req.headers.cookie || '');
    return m ? m[1] : '';
  };
  const allowed = (req, url) => {
    const t = url.searchParams.get('t') || cookieToken(req);
    return t && t.length === token.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(token));
  };

  function sendFile(res, file, extraHead = {}) {
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache', ...extraHead });
      res.end(data);
    });
  }

  function pageHtml() {
    let html = fs.readFileSync(path.join(srcDir, 'stage', 'index.html'), 'utf8');
    html = html.replace('<body class="', '<body class="remote ');
    html = html.replace('<script src="../shared/palette.js"></script>', '<script src="remote-shim.js"></script>\n  <script src="../shared/palette.js"></script>');
    html = html.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n  <meta name="apple-mobile-web-app-capable" content="yes">\n  <meta name="theme-color" content="#000000">');
    return html;
  }

  function readBody(req) {
    return new Promise((resolve) => {
      let b = '';
      req.on('data', (c) => { b += c; if (b.length > 1e4) req.destroy(); });
      req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch { resolve({}); } });
    });
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    if (!allowed(req, url)) { res.writeHead(403, { 'content-type': 'text/plain' }); res.end('Open the link shown in Afterglow on your PC.'); return; }
    const p = decodeURIComponent(url.pathname);
    const cookie = { 'set-cookie': `ag=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000` };

    if (p === '/' || p === '/stage/' || p === '/stage/index.html') {
      if (p !== '/stage/index.html') { res.writeHead(302, { location: '/stage/index.html', ...cookie }); res.end(); return; }
      res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-cache', ...cookie });
      res.end(pageHtml());
      return;
    }
    if (p === '/init') {
      res.writeHead(200, { 'content-type': TYPES['.json'] });
      res.end(JSON.stringify({ ...getState(), now: Date.now() }));
      return;
    }
    if (p === '/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      res.write(`event: hello\ndata: ${JSON.stringify({ now: Date.now() })}\n\n`);
      const c = { res, lastLevel: 0 };
      clients.add(c);
      const ping = setInterval(() => res.write(`event: hello\ndata: ${JSON.stringify({ now: Date.now() })}\n\n`), 15000);
      req.on('close', () => { clearInterval(ping); clients.delete(c); });
      return;
    }
    if (req.method === 'POST' && p === '/media') {
      const b = await readBody(req);
      onMedia(String(b.cmd || ''));
      res.writeHead(204); res.end();
      return;
    }
    if (req.method === 'POST' && p === '/set') {
      const b = await readBody(req);
      const patch = {};
      for (const k of SETTABLE) if (k in b) patch[k] = b[k];
      if (Object.keys(patch).length) onSet(patch);
      res.writeHead(204); res.end();
      return;
    }
    if (p === '/stage/remote-shim.js') return sendFile(res, path.join(__dirname, 'stage', 'remote-shim.js'));
    if (p.startsWith('/node_modules/@mediapipe/selfie_segmentation/')) {
      const f = path.normalize(path.join(mediapipeDir, p.slice('/node_modules/@mediapipe/selfie_segmentation/'.length)));
      if (!f.startsWith(mediapipeDir + path.sep)) { res.writeHead(404); res.end(); return; }
      return sendFile(res, f);
    }
    for (const [prefix, dir] of ROOTS) {
      if (!p.startsWith(prefix)) continue;
      const base = path.join(srcDir, dir);
      const f = path.normalize(path.join(base, p.slice(prefix.length)));
      if (!f.startsWith(base + path.sep)) break;
      return sendFile(res, f);
    }
    res.writeHead(404); res.end();
  }

  function push(channel, payload) {
    if (!clients.size) return;
    const line = `event: ${channel}\ndata: ${JSON.stringify({ now: Date.now(), payload })}\n\n`;
    for (const c of clients) {
      if (channel === 'level') { // ~15 a second is plenty over Wi-Fi
        const t = Date.now();
        if (t - c.lastLevel < 66) continue;
        c.lastLevel = t;
      }
      try { c.res.write(line); } catch {}
    }
  }

  function start(savedToken, host) {
    if (server) return Promise.resolve(info());
    token = savedToken || crypto.randomBytes(12).toString('hex');
    return new Promise((resolve) => {
      server = http.createServer((req, res) => handle(req, res).catch(() => { try { res.writeHead(500); res.end(); } catch {} }));
      const tryPort = (p, left) => {
        server.once('error', (e) => {
          if (left > 0 && e.code === 'EADDRINUSE') tryPort(p + 1, left - 1);
          else { log(`[remote] ${e.message}`); server = null; resolve(null); }
        });
        server.listen(p, host || '0.0.0.0', () => { port = server.address().port; log(`[remote] on port ${port}`); resolve(info()); });
      };
      tryPort(5299, 10);
    });
  }
  function stop() {
    for (const c of clients) { try { c.res.end(); } catch {} }
    clients.clear();
    if (server) server.close();
    server = null;
  }
  function info() {
    return server ? { url: `http://${lanAddress()}:${port}/?t=${token}`, port, token, clients: clients.size } : null;
  }

  return { start, stop, push, info, get running() { return !!server; } };
}

module.exports = { createRemote, lanAddress, LOCAL_KEYS };
