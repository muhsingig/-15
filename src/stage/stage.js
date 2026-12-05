// Lyrics screen: album art, animated background and line-by-line synced lyrics.
const $ = (s) => document.querySelector(s);
const body = document.body;
// Opened as the screensaver: cover + clock only, and any input ends it.
const SCREENSAVER = new URLSearchParams(location.search).has('screensaver');
if (SCREENSAVER) body.classList.add('screensaver', 'quiet');
const els = {
  art: $('#art'), title: $('#title'), artist: $('#artist'), fill: $('#fill'),
  pos: $('#pos'), dur: $('#dur'), lyrics: $('#lyrics'), note: $('#lyrics-note'),
  view: $('#lyrics-view'), clock: $('#clock'), nowLine: $('#now-line'), toast: $('#toast'),
  layers: [...document.querySelectorAll('.bg-layer')],
  lockLayers: [...document.querySelectorAll('.lock-art')],
  lockClock: $('#lock-clock'), lockDate: $('#lock-date'), lockHint: $('#lock-hint')
};
const kr = {
  root: document.getElementById('karaoke'),
  bg: document.querySelector('#karaoke .kr-bg'),
  art: document.querySelector('#karaoke .kr-art'),
  title: document.querySelector('#karaoke .kr-title'),
  artist: document.querySelector('#karaoke .kr-artist'),
  fill: document.querySelector('#karaoke .kr-fill')
};

// How light the cover is decides how much it gets dimmed behind lyrics, so white or pale
// covers don't swallow the words. Contrast.js measures it.
function readability() {
  const r = document.documentElement.style;
  const W = innerWidth, H = innerHeight;
  const mean = Contrast.mean();
  // lyrics screen: the background is the whole cover blurred and drifting, so any light part of
  // it can end up behind the lyrics; go by its lighter parts rather than the average
  const light = Contrast.high(0.8);
  r.setProperty('--bg-dim', Math.max(0, Math.min(0.42, (light - 0.42) * 0.85)).toFixed(3));
  body.classList.toggle('bg-light', light > 0.6);
  // lock screen: the lower part where the lyrics sit, and the clock
  const lower = Contrast.lum({ x: W * 0.1, y: H * 0.38, w: W * 0.85, h: H * 0.55 });
  r.setProperty('--lock-dim', Math.max(0, Math.min(0.5, (lower - 0.4) * 1.0)).toFixed(3));
  body.classList.toggle('lock-light', lower > 0.55);
  const clock = Contrast.lum({ x: W * 0.3, y: H * 0.1, w: W * 0.4, h: H * 0.2 });
  body.classList.toggle('clock-light', clock > 0.62);
  // karaoke: the blurred cover behind the two lines
  r.setProperty('--k-dim', (0.42 + Math.max(0, mean - 0.3) * 0.7).toFixed(3));
}

Constellation.init($('#sky-groups'));
Karaoke.init(kr.root, { meaning: () => !!settings.lyricsMeaning });
kr.root.querySelector('.kr-exit').addEventListener('click', () => afterglow.set({ layout: settings.layoutBeforeKaraoke || 'lyrics' }));
LockStyles.init($('#lock-styles'));
els.lockDepth = $('#lock-depth');
const STYLES = ['constellation', 'pulse', 'karaoke', 'vinyl'];
const STYLE_NAMES = { constellation: 'Constellation lyrics', pulse: 'One word at a time', karaoke: 'Karaoke line', vinyl: 'Vinyl' };
if (SCREENSAVER) {
  const wake = new URLSearchParams(location.search).get('wake');
  els.lockHint.textContent = wake === 'lock' ? 'Move the mouse or press a key to unlock' : 'Move the mouse or press a key to wake';
}

let np = { status: 'none' };
let receivedAt = Date.now();
let settings = {};
let lyr = { state: 'none', lines: [] };
let display = [];       // lines actually rendered (with "• • •" gaps)
let activeIdx = -2;
let currentArt = null;
let layerIdx = 0;

// ---------- helpers ----------
const fmt = (ms) => {
  if (!isFinite(ms) || ms < 0) ms = 0;
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
function positionNow() {
  if (!np || np.status === 'none') return 0;
  const now = Date.now();
  // Trust the player's own timestamp when it looks sane, else when we heard about it.
  const base = np.updatedAtMs > now - 864e5 && np.updatedAtMs <= now + 2000 ? np.updatedAtMs : receivedAt;
  let p = np.positionMs + (np.status === 'playing' ? now - base : 0);
  if (np.durationMs > 0) p = Math.min(p, np.durationMs);
  return Math.max(0, p);
}
let toastTimer;
function toast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), 1400);
}

// ---------- now playing ----------
async function applyNowPlaying(next) {
  const trackChanged = next.key !== np.key;
  np = next; receivedAt = Date.now();
  const has = np.status !== 'none' && np.title;
  body.classList.toggle('idle', !has);
  body.classList.toggle('playing', np.status === 'playing');
  LockStyles.playing(np.status === 'playing');
  els.title.textContent = has ? np.title : 'Nothing playing';
  els.artist.textContent = has ? (np.artist || np.album || '') : 'Play a song in Spotify, YouTube or any player';
  els.dur.textContent = fmt(np.durationMs);
  kr.title.textContent = els.title.textContent;
  kr.artist.textContent = has ? (np.artist || '') : '';
  document.title = has ? `${np.title} — ${np.artist}` : 'Afterglow';
  if (trackChanged) onTrackChanged();
  if (trackChanged || np.thumbnail !== currentArt) await setArt(np.thumbnail || null);
}

async function setArt(src) {
  currentArt = src;
  await Contrast.setArt(src);
  if (src !== currentArt) return;
  if (src) { kr.art.src = src; kr.art.style.visibility = ''; } else { kr.art.removeAttribute('src'); kr.art.style.visibility = 'hidden'; }
  kr.bg.style.backgroundImage = src ? `url("${src}")` : 'none';
  readability();
  if (src) { els.art.src = src; els.art.classList.add('on'); } else { els.art.removeAttribute('src'); els.art.classList.remove('on'); }
  // cross-fade the blurred background
  layerIdx = 1 - layerIdx;
  const layer = els.layers[layerIdx];
  layer.querySelectorAll('.blob').forEach((b) => { b.style.backgroundImage = src ? `url("${src}")` : 'none'; });
  els.layers.forEach((l, i) => l.classList.toggle('on', i === layerIdx && !!src));
  // lock-screen view: the cover fills the screen, and the glass clock is cut from it
  const lockLayer = els.lockLayers[layerIdx];
  lockLayer.style.backgroundImage = src ? `url("${src}")` : 'none';
  els.lockLayers.forEach((l, i) => l.classList.toggle('on', i === layerIdx && !!src));
  body.classList.toggle('no-art', !src);
  glassClock();
  LockStyles.setArt(src);
  updateDepth();
  const pal = await Palette.from(src);
  const r = document.documentElement.style;
  pal.colors.forEach((c, i) => r.setProperty(`--c${i + 1}`, Palette.css(c)));
  r.setProperty('--avg', Palette.css(pal.average));
  // lyric words take a soft tint of the cover's brightest colour
  const lum3 = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  const bright = [...pal.colors].sort((a, b) => lum3(b) - lum3(a))[0] || [255, 255, 255];
  // warm it a little, like the gold words in the reel
  const warm = [Math.min(255, bright[0] * 1.08 + 18), bright[1] * 1.0 + 6, bright[2] * 0.82];
  r.setProperty('--word', Palette.css(warm.map((v) => Math.round(Math.min(255, v + (255 - v) * 0.4)))));
  // karaoke fill: the cover's most colourful shade, made light enough to read on a dark row
  const sat = (c) => (Math.max(...c) - Math.min(...c)) / (Math.max(...c) || 1);
  const vivid = [...pal.colors].sort((a, b) => sat(b) * (lum3(b) + 40) - sat(a) * (lum3(a) + 40))[0] || [255, 150, 90];
  const [kh, ks, kl] = Palette.toHsl(vivid);
  let k = ks < 0.2 ? [255, 168, 96] /* grey covers: a warm default */ : Palette.fromHsl([kh, Math.max(ks, 0.75), 0.5]);
  // light enough to read on the darkened rows, but still clearly coloured next to the white words
  for (let l = 0.5; l < 0.8 && lum3(k) < 160; l += 0.03) k = Palette.fromHsl([kh, Math.max(ks, 0.75), l]);
  r.setProperty('--k-sung', Palette.css(k.map(Math.round)));
  // Light covers wash out an "overlay" clock; switch to a solid one.
  const lum = (0.299 * pal.average[0] + 0.587 * pal.average[1] + 0.114 * pal.average[2]) / 255;
  els.clock.classList.toggle('solid', lum < 0.35);
}

// The lock-screen clock looks like frosted glass: the digits show the cover behind them,
// blurred and brightened. A screen-sized blurred copy is drawn once per cover and lined up
// with the real one, then clipped to the digits.
let glassSrc = null, glassFor = '';
function glassClock() {
  const src = currentArt;
  const W = innerWidth, H = innerHeight;
  const want = `${src}|${W}x${H}`;
  if (!src) { els.lockClock.style.backgroundImage = 'none'; glassFor = ''; return; }
  if (want !== glassFor) {
    glassFor = want;
    const img = new Image();
    img.onload = () => {
      if (glassFor !== want) return;
      const c = document.createElement('canvas');
      const k = 0.5; // half size is plenty once blurred
      c.width = Math.round(W * k); c.height = Math.round(H * k);
      const ctx = c.getContext('2d');
      const s = Math.max(c.width / img.width, c.height / img.height);
      const dw = img.width * s, dh = img.height * s;
      // a pale cover would make bright glass digits vanish, so they're darkened there instead
      ctx.filter = body.classList.contains('clock-light') ? 'blur(7px) brightness(0.72) saturate(1.5)' : 'blur(7px) brightness(1.5) saturate(1.35)';
      ctx.drawImage(img, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh);
      glassSrc = c.toDataURL('image/jpeg', 0.85);
      els.lockClock.style.backgroundImage = `url("${glassSrc}")`;
      alignGlass();
    };
    img.src = src;
  }
  alignGlass();
}
function alignGlass() {
  const r = els.lockClock.getBoundingClientRect();
  els.lockClock.style.backgroundSize = `${innerWidth}px ${innerHeight}px`;
  els.lockClock.style.backgroundPosition = `${-r.left}px ${-r.top}px`;
}

// Depth effect: the people in the cover are drawn again on top of the clock, cut out by
// a mask. Only used when they overlap the clock a little (not when they'd hide it).
let depthFor = null;
async function updateDepth() {
  const src = currentArt;
  const want = settings.lockDepth !== false && body.classList.contains('layout-art') && src;
  if (!want) { body.classList.remove('depth-on'); return; }
  const key = `${src}|${innerWidth}x${innerHeight}`;
  if (depthFor === key) return;
  depthFor = key;
  const mask = await Depth.maskFor(src);
  if (depthFor !== key || currentArt !== src) return;
  if (!mask) { body.classList.remove('depth-on'); return; }
  els.lockDepth.style.backgroundImage = `url("${src}")`;
  els.lockDepth.style.webkitMaskImage = `url("${mask}")`;
  const rect = els.lockClock.getBoundingClientRect();
  const cov = await Depth.coverage(mask, rect, innerWidth, innerHeight);
  if (depthFor !== key) return;
  body.classList.toggle('depth-on', cov > 0.02 && cov < 0.45);
}

// ---------- lyrics ----------
// Hindi lines can be shown in English letters (setting: lyricsScript = 'latin').
const shown = (text) => (settings.lyricsScript === 'latin' ? Translit.toLatin(text) : text);
function buildDisplay() {
  display = [];
  if (lyr.state === 'synced') {
    const src = lyr.lines;
    if (src.length && src[0].t > 3500) display.push({ t: 0, dots: true });
    src.forEach((l, i) => {
      const nextT = src[i + 1]?.t ?? Infinity;
      if (!l.text) {
        if (nextT - l.t > 4000) display.push({ t: l.t, dots: true });
        return;
      }
      display.push({ t: l.t, text: l.text, meaning: l.meaning || '', words: l.words || null });
    });
  } else if (lyr.state === 'plain') {
    display = lyr.lines.map((l) => ({ t: null, text: l.text || ' ', meaning: l.meaning || '' }));
  }
  const withMeaning = !!settings.lyricsMeaning;
  els.lyrics.innerHTML = '';
  for (const l of display) {
    const d = document.createElement('div');
    d.className = 'line' + (l.dots ? ' dots' : '') + (lyr.state === 'plain' ? ' plain' : '');
    if (l.dots) d.innerHTML = '<i></i><i></i><i></i>';
    else {
      d.textContent = shown(l.text);
      if (withMeaning && l.meaning) { const m = document.createElement('span'); m.className = 'mean'; m.textContent = l.meaning; d.appendChild(m); }
    }
    els.lyrics.appendChild(d);
  }
  activeIdx = -2;
  els.lyrics.style.transition = 'none';
  els.lyrics.style.transform = `translateY(${els.view.clientHeight * 0.36}px)`;
  requestAnimationFrame(() => { els.lyrics.style.transition = ''; });

  const notes = {
    loading: 'Finding lyrics…',
    missing: 'No lyrics found for this song. Press Ctrl+E to add them',
    instrumental: '♪ Instrumental',
    none: ''
  };
  els.note.textContent = display.length
    ? (lyr.state === 'plain' ? 'Not synced yet. Press Ctrl+E to tap along and sync them' : '')
    : (notes[lyr.state] ?? '');
  Constellation.setLines(lyr.state === 'synced' ? display : [], shown);
}

// Lyrics and song details arrive separately and not always in the same order,
// so lyrics for a song we haven't switched to yet are held until it shows up.
let pendingLyrics = null;
function applyLyrics(next) {
  if (!next) return;
  if (next.key !== undefined && next.key !== (np.key || '')) {
    if (next.key) pendingLyrics = next;
    return;
  }
  pendingLyrics = null;
  lyr = { lines: [], ...next };
  buildDisplay();
}
function onTrackChanged() {
  if (pendingLyrics && pendingLyrics.key === np.key) applyLyrics(pendingLyrics);
  else applyLyrics({ key: np.key || '', state: np.key ? 'loading' : 'none' }); // never leave the old song's words up
}

function setActive(idx) {
  if (idx === activeIdx) return;
  const prev = activeIdx;
  activeIdx = idx;
  const nodes = els.lyrics.children;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const dist = Math.abs(i - idx);
    n.classList.toggle('active', i === idx);
    n.classList.toggle('past', i < idx);
    n.style.setProperty('--blur', `${Math.min(dist * 0.8, 4)}px`);
    // ripple: lines further down start moving a touch later
    n.style.transitionDelay = idx > prev && i > idx ? `${Math.min((i - idx) * 45, 300)}ms` : '0ms';
  }
  const target = nodes[Math.max(idx, 0)];
  const anchor = els.view.clientHeight * 0.36;
  const y = target ? anchor - target.offsetTop : anchor;
  els.lyrics.style.transition = 'transform .8s cubic-bezier(.22,.9,.25,1)';
  els.lyrics.style.transform = `translateY(${y}px)`;

  // single-line readout for the "art" layout
  const line = display[idx];
  const text = line && !line.dots ? shown(line.text) + (settings.lyricsMeaning && line.meaning ? ` · ${line.meaning}` : '') : '';
  if (els.nowLine.textContent !== text) {
    els.nowLine.classList.add('swap');
    setTimeout(() => { els.nowLine.textContent = text; els.nowLine.classList.remove('swap'); }, 180);
  }
}

// ---------- frame loop ----------
function tick() {
  const pos = positionNow();
  const dur = np.durationMs || 0;
  els.fill.style.width = dur ? `${(pos / dur) * 100}%` : '0%';
  if (body.classList.contains('layout-karaoke')) {
    kr.fill.style.width = els.fill.style.width;
    if (!(lyr.state === 'synced' && display.length && dur > 0)) Karaoke.update(0, lyr.state === 'synced' ? 'loading' : lyr.state);
  }
  els.pos.textContent = fmt(pos);

  if (lyr.state === 'synced' && display.length && dur > 0) {
    const t = pos + (settings.lyricsOffsetMs || 0) + 150; // show lines a hair early, like Apple Music
    let idx = -1;
    for (let i = 0; i < display.length; i++) { if (display[i].t <= t) idx = i; else break; }
    setActive(idx);
    if (body.classList.contains('layout-karaoke')) Karaoke.update(t, 'synced');
    if (body.classList.contains('layout-art') && settings.lockLyrics !== false) {
      if ((settings.lockStyle || 'constellation') === 'constellation') Constellation.update(t, innerWidth, innerHeight);
      else LockStyles.update(t, !!settings.lyricsMeaning);
    }
  } else if (lyr.state === 'plain' && display.length && dur > 0) {
    // No timestamps: scroll through the words at the song's pace.
    const idx = Math.floor((pos / dur) * display.length * 1.05);
    setActive(Math.min(display.length - 1, Math.max(0, idx - 2)));
  }
  requestAnimationFrame(tick);
}

function updateClock() {
  const d = new Date();
  els.clock.textContent = `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (els.lockClock.textContent !== els.clock.textContent) { els.lockClock.textContent = els.clock.textContent; alignGlass(); }
  if (SCREENSAVER) alignGlass(); // the clock drifts slowly in the screensaver
  els.lockDate.textContent = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '');
}

// ---------- input ----------
function setLayout(layout) {
  if (SCREENSAVER) layout = 'art';
  body.classList.toggle('layout-lyrics', layout !== 'art' && layout !== 'karaoke');
  body.classList.toggle('layout-art', layout === 'art');
  body.classList.toggle('layout-karaoke', layout === 'karaoke');
  if (layout !== 'karaoke') Karaoke.reset();
  if (layout === 'art') requestAnimationFrame(() => { alignGlass(); updateDepth(); });
  activeIdx = -2;
  if (layout !== 'art') Constellation.clear();
}

document.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', () => {
  const key = b.dataset.toggle;
  const on = key === 'glow' ? !settings.glow : settings[key] === false;
  afterglow.set({ [key]: on });
  toast(key === 'glow' ? (on ? 'Edge glow on' : 'Edge glow off') : (on ? 'Lyrics on' : 'Lyrics off'));
}));
document.querySelector('[data-exit]').addEventListener('click', () => { afterglow.set({ layout: 'lyrics' }); toast('Lyrics'); });
function applyToggles() {
  document.querySelector('[data-toggle="glow"]').classList.toggle('active', !!settings.glow);
  document.querySelector('[data-toggle="lockLyrics"]').classList.toggle('active', settings.lockLyrics !== false);
  body.classList.toggle('lock-lyrics-off', settings.lockLyrics === false);
  if (settings.lockLyrics === false) Constellation.clear();
  const st = STYLES.includes(settings.lockStyle) ? settings.lockStyle : 'constellation';
  if (LockStyles.style !== st) { LockStyles.setStyle(st); Constellation.clear(); }
  body.dataset.lockStyle = st;
  body.classList.toggle('lock-motion', settings.lockMotion !== false);
  if (settings.lockDepth === false) body.classList.remove('depth-on'); else updateDepth();
}

document.querySelectorAll('[data-media]').forEach((b) => b.addEventListener('click', () => afterglow.media(b.dataset.media)));
document.querySelectorAll('[data-win]').forEach((b) => b.addEventListener('click', () => afterglow.window(b.dataset.win)));
document.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) afterglow.window('fullscreen'); });

if (SCREENSAVER) {
  const wakeUp = (e) => { e.preventDefault(); e.stopImmediatePropagation(); afterglow.screensaverWake(); };
  let start = null;
  document.addEventListener('keydown', wakeUp, true);
  document.addEventListener('mousedown', wakeUp, true);
  document.addEventListener('wheel', wakeUp, true);
  document.addEventListener('mousemove', (e) => {
    if (!start) { start = [e.screenX, e.screenY]; return; }
    if (Math.hypot(e.screenX - start[0], e.screenY - start[1]) > 12) afterglow.screensaverWake();
  }, true);
}

document.addEventListener('keydown', (e) => {
  if (LyricsEditor.isOpen()) return;
  if (e.repeat && !['[', ']'].includes(e.key)) return;
  if (e.ctrlKey && (e.key === 'e' || e.key === 'E')) {
    e.preventDefault();
    if (!np.key) { toast('Play a song first'); return; }
    LyricsEditor.open(lyr, np);
    return;
  }
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  switch (e.key) {
    case ' ': e.preventDefault(); afterglow.media('toggle'); break;
    case 'ArrowRight': afterglow.media('next'); break;
    case 'ArrowLeft': afterglow.media('prev'); break;
    case 'f': case 'F': case 'F11': e.preventDefault(); afterglow.window('fullscreen'); break;
    case 'Escape': afterglow.window('exit-fullscreen'); break;
    case 'k': case 'K': {
      if (SCREENSAVER) break;
      const layout = settings.layout === 'karaoke' ? (settings.layoutBeforeKaraoke || 'lyrics') : 'karaoke';
      afterglow.set(layout === 'karaoke' ? { layout, layoutBeforeKaraoke: settings.layout || 'lyrics' } : { layout });
      toast(layout === 'karaoke' ? 'Karaoke' : (layout === 'art' ? 'Lock screen' : 'Lyrics'));
      break;
    }
    case 'm': case 'M': {
      const layout = settings.layout === 'art' ? 'lyrics' : 'art'; // from karaoke: to the lock screen
      afterglow.set({ layout }); toast(layout === 'art' ? 'Lock screen' : 'Lyrics'); break;
    }
    case 's': case 'S': {
      const cur = STYLES.indexOf(settings.lockStyle || 'constellation');
      const lockStyle = STYLES[(cur + 1) % STYLES.length];
      afterglow.set({ lockStyle }); toast(STYLE_NAMES[lockStyle]); break;
    }
    case 'd': case 'D': {
      const on = settings.lockDepth === false;
      afterglow.set({ lockDepth: on }); toast(on ? 'Depth effect on' : 'Depth effect off'); break;
    }
    case 'l': case 'L': {
      const on = settings.lockLyrics === false;
      afterglow.set({ lockLyrics: on }); toast(on ? 'Lyrics on' : 'Lyrics off'); break;
    }
    case 't': case 'T': {
      const latin = settings.lyricsScript !== 'latin';
      afterglow.set({ lyricsScript: latin ? 'latin' : 'original' });
      toast(latin ? 'Hindi lyrics in English letters' : 'Hindi lyrics in Hindi script');
      break;
    }
    case 'r': case 'R':
      if (SCREENSAVER || body.classList.contains('remote')) break; // reels are recorded on the PC
      if (!Recorder.recording && !np.key) { toast('Play a song first'); break; }
      Recorder.toggle(); break;
    case 'e': case 'E': {
      const on = !settings.lyricsMeaning;
      afterglow.set({ lyricsMeaning: on }); toast(on ? 'English meaning on' : 'English meaning off'); break;
    }
    case 'g': case 'G': afterglow.set({ glow: !settings.glow }); toast(settings.glow ? 'Edge glow off' : 'Edge glow on'); break;
    case '[': case ']': {
      const step = e.key === ']' ? 100 : -100;
      const v = Math.max(-5000, Math.min(5000, (settings.lyricsOffsetMs || 0) + step));
      afterglow.set({ lyricsOffsetMs: v });
      toast(v === 0 ? 'Lyrics in sync' : `Lyrics ${v > 0 ? 'earlier' : 'later'} by ${(Math.abs(v) / 1000).toFixed(1)}s`);
      break;
    }
  }
});

let idleTimer;
function wake() {
  if (SCREENSAVER) return;
  body.classList.remove('quiet');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => body.classList.add('quiet'), 2600);
}
['mousemove', 'mousedown', 'keydown'].forEach((ev) => document.addEventListener(ev, wake));

window.addEventListener('resize', () => { readability(); const i = activeIdx; activeIdx = -2; setActive(i); glassClock(); updateDepth(); });

// ---------- wiring ----------
afterglow.on('nowplaying', applyNowPlaying);
afterglow.on('lyrics', applyLyrics);
afterglow.on('settings', (s) => {
  const scriptChanged = s.lyricsScript !== settings.lyricsScript || !!s.lyricsMeaning !== !!settings.lyricsMeaning;
  settings = s; setLayout(s.layout); applyToggles();
  if (scriptChanged && display.length) buildDisplay();
});
afterglow.on('level', (l) => document.documentElement.style.setProperty('--level', l.toFixed(3)));
afterglow.on('beat', () => Constellation.beat(positionNow() + (settings.lyricsOffsetMs || 0) + 150));

Recorder.init({
  songTime: () => positionNow() + (settings.lyricsOffsetMs || 0) + 150,
  art: () => currentArt,
  np: () => np,
  depthOn: () => settings.lockDepth !== false,
  motion: () => settings.lockMotion !== false,
  lyricsOn: () => settings.lockLyrics !== false && lyr.state === 'synced',
  wordColor: () => getComputedStyle(document.documentElement).getPropertyValue('--word').trim() || '#ffd9c2',
  toast,
  save: (bytes, ext, title) => afterglow.saveRecording(bytes, ext, title)
});
LyricsEditor.init({ positionNow, toast, media: (c) => afterglow.media(c), save: (text) => afterglow.saveLyrics(text) });

(async () => {
  const init = await afterglow.init();
  settings = init.settings; setLayout(settings.layout); applyToggles();
  await applyNowPlaying(init.nowPlaying);
  if (init.lyrics) applyLyrics(init.lyrics);
  updateClock(); setInterval(updateClock, 1000);
  wake();
  requestAnimationFrame(tick);
})();
