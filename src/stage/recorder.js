// Reel recorder (R): records a 1080 x 1920 vertical video of the lock screen (cover,
// glass clock, depth cut-out and the word constellation) with the music playing on the PC,
// ready to post as a reel or story. Drawn straight onto a canvas, so the window can stay
// any size and nothing else on screen ends up in the video.
window.Recorder = (() => {
  const W = 1080, H = 1920, MAX_MS = 3 * 60 * 1000;
  let deps, canvas, ctx, rec = null, chunks = [], started = 0, raf = 0, audio = null, stopTimer = 0;
  let art = null, artSrc = '', glass = null, mask = null, maskFor = '';
  let groups = [], lastIdx = -2;

  const ease = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
  function rng(seed) { let h = 2166136261; for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296; }

  async function loadArt(src) {
    if (!src || src === artSrc) return;
    artSrc = src; art = null; glass = null; mask = null; maskFor = '';
    const img = new Image(); img.src = src;
    try { await img.decode(); } catch { return; }
    if (artSrc !== src) return;
    art = img;
    // blurred, brightened copy for the glass clock, at full frame size
    glass = document.createElement('canvas'); glass.width = W; glass.height = H;
    const g = glass.getContext('2d');
    g.filter = 'blur(10px) brightness(1.5) saturate(1.35)';
    drawCover(g, img, 1);
    // people cut-out for the depth effect
    if (deps.depthOn()) {
      const m = await Depth.maskFor(src);
      if (artSrc !== src || !m) return;
      const mi = new Image(); mi.src = m; await mi.decode();
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const x = c.getContext('2d');
      drawCover(x, mi, 1);
      x.globalCompositeOperation = 'source-in';
      drawCover(x, img, 1);
      mask = c; maskFor = src;
    }
  }

  // background-size: cover, with a slow drift (the reel's Ken Burns move) when zoom > 1
  function drawCover(x, img, zoom, dx = 0, dy = 0) {
    const s = Math.max(W / img.width, H / img.height) * zoom;
    x.drawImage(img, (W - img.width * s) / 2 + dx, (H - img.height * s) / 2 + dy, img.width * s, img.height * s);
  }

  function star(x, cx, cy, r) {
    x.beginPath();
    x.moveTo(cx, cy - r);
    x.quadraticCurveTo(cx + r * 0.12, cy - r * 0.12, cx + r, cy);
    x.quadraticCurveTo(cx + r * 0.12, cy + r * 0.12, cx, cy + r);
    x.quadraticCurveTo(cx - r * 0.12, cy + r * 0.12, cx - r, cy);
    x.quadraticCurveTo(cx - r * 0.12, cy - r * 0.12, cx, cy - r);
    x.fill();
  }

  // lay a line's words out as a little constellation (same idea as the live view)
  function layout(line, index) {
    const r = rng(`${index}|${line.text}`);
    const fs = 64;
    ctx.font = `600 ${fs}px "SF Pro Rounded", "Segoe UI Variable Display", "Segoe UI", sans-serif`;
    let x = W * (0.18 + r() * 0.2), y = H * (0.44 + r() * 0.06);
    const nodes = [];
    const hits = (x0, y0, tw) => nodes.some((n) => x0 < n.x + n.tw + 30 && x0 + tw + 30 > n.x && y0 > n.y - fs * 1.25 && y0 - fs * 1.25 < n.y);
    for (const w of line.words) {
      const tw = ctx.measureText(w.text).width;
      if (x + tw > W * 0.92) { x = W * (0.1 + r() * 0.25); y += fs * (1.6 + r() * 0.6); }
      for (let k = 0; k < 12 && hits(x, y, tw); k++) { y += fs * 0.8; if (y > H * 0.8) { y = H * 0.42; x = W * (0.1 + r() * 0.5); } }
      nodes.push({ ...w, x, y, tw, sx: x - 18 - r() * 16, sy: y - fs * (0.7 + r() * 0.5), sr: 9 + r() * 9 });
      x += tw + fs * (0.45 + r() * 0.9);
      y += (r() - 0.45) * fs * 0.9;
      y = Math.min(H * 0.78, Math.max(H * 0.42, y));
    }
    return { index, nodes, born: performance.now(), dying: 0 };
  }

  function frame() {
    if (!rec) return;
    const now = performance.now();
    const t = deps.songTime();
    const x = ctx;
    x.globalCompositeOperation = 'source-over';
    x.filter = 'none';
    x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
    loadArt(deps.art());

    const drift = deps.motion() ? 1.06 + 0.035 * Math.sin(now / 9000) : 1;
    const dx = deps.motion() ? 18 * Math.sin(now / 13000) : 0, dy = deps.motion() ? 14 * Math.cos(now / 11000) : 0;
    if (art) drawCover(x, art, drift, dx, dy);
    const shade = x.createLinearGradient(0, 0, 0, H);
    shade.addColorStop(0, 'rgba(0,0,0,.22)'); shade.addColorStop(0.3, 'rgba(0,0,0,0)');
    shade.addColorStop(0.7, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(0,0,0,.4)');
    x.fillStyle = shade; x.fillRect(0, 0, W, H);

    // date + glass clock
    const d = new Date();
    const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/i, '');
    const date = d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
    x.textAlign = 'center'; x.textBaseline = 'alphabetic';
    x.font = '600 46px "Segoe UI Variable Display", "Segoe UI", sans-serif';
    x.fillStyle = 'rgba(255,255,255,.85)'; x.shadowColor = 'rgba(0,0,0,.25)'; x.shadowBlur = 10;
    x.fillText(date, W / 2, 300);
    x.shadowBlur = 0;
    const clockFont = '600 290px "SF Pro Rounded", "Segoe UI Variable Display", "Segoe UI", sans-serif';
    if (glass) {
      const c = document.createElement('canvas'); c.width = W; c.height = 360;
      const g = c.getContext('2d');
      g.font = clockFont; g.textAlign = 'center'; g.fillStyle = '#fff';
      g.fillText(time, W / 2, 300);
      g.globalCompositeOperation = 'source-in';
      g.drawImage(glass, 0, -280, W, H);
      x.drawImage(c, 0, 280);
    }
    x.font = clockFont; x.lineWidth = 2.5; x.strokeStyle = 'rgba(255,255,255,.5)';
    if (!glass) { x.fillStyle = 'rgba(255,255,255,.92)'; x.fillText(time, W / 2, 580); }
    x.strokeText(time, W / 2, 580);
    if (mask && maskFor === artSrc && art) {
      x.save(); x.translate(W / 2, H / 2); x.scale(drift, drift); x.translate(-W / 2 + dx / drift, -H / 2 + dy / drift);
      x.drawImage(mask, 0, 0); x.restore();
    }

    // word constellation
    if (deps.lyricsOn()) {
      const { index, line } = Constellation.lineAt(t);
      if (index !== lastIdx) {
        for (const g of groups) if (!g.dying) g.dying = now;
        if (line && !line.gap && line.words && line.words.length) groups.push(layout(line, index));
        lastIdx = index;
      }
      groups = groups.filter((g) => !g.dying || now - g.dying < 1400);
      const word = deps.wordColor();
      for (const g of groups) {
        const fade = g.dying ? 1 - ease((now - g.dying) / 1400) : 1;
        const lift = g.dying ? -24 * ease((now - g.dying) / 1400) : 0;
        x.save(); x.translate(0, lift); x.globalAlpha = fade;
        const on = g.nodes.filter((n) => Constellation.wordOn(n.at, t));
        x.strokeStyle = 'rgba(255,255,255,.55)'; x.lineWidth = 1.6;
        for (let i = 1; i < on.length; i++) {
          x.beginPath(); x.moveTo(on[i - 1].sx, on[i - 1].sy); x.lineTo(on[i].sx, on[i].sy); x.stroke();
        }
        x.font = '600 64px "SF Pro Rounded", "Segoe UI Variable Display", "Segoe UI", sans-serif';
        x.textAlign = 'left';
        on.forEach((n, i) => {
          const newest = i === on.length - 1 && !g.dying;
          x.fillStyle = '#fff'; x.shadowColor = 'rgba(255,255,255,.9)'; x.shadowBlur = newest ? 26 : 12;
          star(x, n.sx, n.sy, newest ? n.sr * 1.4 : n.sr);
          // dark outline first, so words stay readable on pale covers
          x.shadowBlur = 0; x.lineJoin = 'round'; x.lineWidth = 10; x.strokeStyle = 'rgba(10,8,12,.42)';
          x.strokeText(n.text, n.x, n.y);
          x.shadowColor = newest ? 'rgba(255,255,255,.75)' : 'rgba(0,0,0,.35)'; x.shadowBlur = newest ? 30 : 8;
          x.fillStyle = newest ? '#fff' : word;
          x.fillText(n.text, n.x, n.y);
        });
        x.restore();
      }
      x.shadowBlur = 0;
    }

    // song pill at the bottom
    const np = deps.np();
    if (np && np.title) {
      const label = `${np.title}${np.artist ? ` · ${np.artist}` : ''}`;
      x.font = '600 36px "Segoe UI Variable Text", "Segoe UI", sans-serif'; x.textAlign = 'center';
      const tw = Math.min(W * 0.8, x.measureText(label).width);
      x.fillStyle = 'rgba(20,18,24,.38)';
      x.beginPath(); x.roundRect(W / 2 - tw / 2 - 34, H - 210, tw + 68, 74, 37); x.fill();
      x.fillStyle = 'rgba(255,255,255,.92)';
      x.fillText(label, W / 2, H - 160, W * 0.8);
    }
    raf = requestAnimationFrame(frame);
  }

  function pickType() {
    for (const t of ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'])
      if (MediaRecorder.isTypeSupported(t)) return t;
    return '';
  }

  async function start() {
    if (rec) return;
    canvas = canvas || Object.assign(document.createElement('canvas'), { width: W, height: H });
    ctx = canvas.getContext('2d');
    groups = []; lastIdx = -2;
    const stream = canvas.captureStream(30);
    try {
      // the music playing on the PC (Windows loopback); the screen video is thrown away
      audio = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      audio.getVideoTracks().forEach((tr) => tr.stop());
      audio.getAudioTracks().forEach((tr) => stream.addTrack(tr));
    } catch { audio = null; deps.toast('Recording without sound (could not hear the PC)'); }
    const type = pickType();
    rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 12e6, audioBitsPerSecond: 192e3 });
    chunks = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = finish;
    rec.start(1000);
    started = performance.now();
    document.body.classList.add('recording');
    raf = requestAnimationFrame(frame);
    stopTimer = setTimeout(stop, MAX_MS);
    deps.toast('Recording a reel. Press R to stop');
  }

  function stop() {
    if (!rec || rec.state === 'inactive') return;
    clearTimeout(stopTimer);
    rec.stop();
  }

  async function finish() {
    cancelAnimationFrame(raf);
    const type = rec.mimeType || 'video/webm';
    rec = null;
    document.body.classList.remove('recording');
    if (audio) audio.getTracks().forEach((tr) => tr.stop());
    audio = null;
    const secs = Math.round((performance.now() - started) / 1000);
    const blob = new Blob(chunks, { type });
    chunks = [];
    if (secs < 1 || !blob.size) { deps.toast('Recording too short'); return; }
    deps.toast('Saving the reel…');
    const np = deps.np() || {};
    const file = await deps.save(new Uint8Array(await blob.arrayBuffer()), type.startsWith('video/mp4') ? 'mp4' : 'webm', np.title || 'Afterglow');
    deps.toast(file ? `Saved ${secs}s reel in Videos › Afterglow` : 'Could not save the reel');
  }

  function init(d) { deps = d; }
  return { init, start, stop, toggle: () => (rec ? stop() : start()), get recording() { return !!rec; } };
})();
