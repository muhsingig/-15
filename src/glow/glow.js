// Edge glow overlay: lights the screen border in the album's colours and pulses with the music.
const canvas = document.getElementById('glow');
const rim = document.getElementById('rim');
const ctx = canvas.getContext('2d');
const mask = document.createElement('canvas');
const mctx = mask.getContext('2d');

// The main screen's glow listens to the audio; glows on other screens follow its level.
const FOLLOWER = new URLSearchParams(location.search).has('follower');
let followed = { level: 0, at: 0 };
const SCALE = 1 / 6;   // draw small, let the GPU upscale it — the glow is soft anyway

let settings = { glowIntensity: 1, glowWidth: 1, reactive: true };
let np = { status: 'none' };
let target = Palette.FALLBACK.map((c) => c.slice());
let colors = Palette.FALLBACK.map((c) => c.slice());
let currentArt = undefined;

// ---------- sizing ----------
function resize() {
  canvas.width = mask.width = Math.max(32, Math.round(innerWidth * SCALE));
  canvas.height = mask.height = Math.max(32, Math.round(innerHeight * SCALE));
}
addEventListener('resize', resize);
resize();

// ---------- audio (system loopback) ----------
let analyser = null, freq = null, wave = null;
let env = 0, peak = 0.05, bassAvg = 0, kick = 0, lastKick = 0;

async function startAudio() {
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: { width: 16, height: 16, frameRate: 1 } });
    stream.getVideoTracks().forEach((t) => t.stop()); // we only want the sound levels
    if (!stream.getAudioTracks().length) throw new Error('no audio track');
    const ac = new AudioContext();
    const src = ac.createMediaStreamSource(stream);
    analyser = ac.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.55;
    src.connect(analyser);
    freq = new Uint8Array(analyser.frequencyBinCount);
    wave = new Float32Array(analyser.fftSize);
    console.log('[glow] audio-reactive on');
  } catch (err) {
    console.warn('[glow] audio capture unavailable, using gentle breathing:', err.message);
  }
}

function readLevel(now) {
  if (!analyser) return null;
  analyser.getByteFrequencyData(freq);
  analyser.getFloatTimeDomainData(wave);
  let sum = 0;
  for (let i = 0; i < wave.length; i++) sum += wave[i] * wave[i];
  const rms = Math.sqrt(sum / wave.length);
  // bass: roughly 30-180 Hz at 48 kHz / 1024 bins
  let bass = 0;
  for (let i = 1; i < 5; i++) bass += freq[i];
  bass /= 4 * 255;

  // loudness envelope with fast attack, slow release, normalised to the song's own peaks
  env = rms > env ? env + (rms - env) * 0.5 : env + (rms - env) * 0.08;
  peak = Math.max(peak * 0.9985, env, 0.02);
  const loud = Math.min(1, env / peak);

  // kick detection on bass jumps
  bassAvg += (bass - bassAvg) * 0.04;
  if (bass > bassAvg * 1.3 && bass > 0.35 && now - lastKick > 220) { kick = 1; lastKick = now; afterglow.beat(); }
  kick *= 0.9;
  if (rms < 0.002) return 0; // silence
  return Math.min(1, loud * 0.6 + kick * 0.5);
}

// ---------- drawing ----------
const lerp = (a, b, t) => a + (b - a) * t;
const rgba = (c, a) => `rgba(${c[0] | 0}, ${c[1] | 0}, ${c[2] | 0}, ${a})`;

function drawMask(w, h, depth) {
  mctx.globalCompositeOperation = 'source-over';
  mctx.clearRect(0, 0, w, h);
  mctx.globalCompositeOperation = 'lighter';
  const edge = (x0, y0, x1, y1, rx, ry, rw, rh) => {
    const g = mctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(0.18, 'rgba(0,0,0,.72)');
    g.addColorStop(0.45, 'rgba(0,0,0,.28)');
    g.addColorStop(0.75, 'rgba(0,0,0,.07)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    mctx.fillStyle = g;
    mctx.fillRect(rx, ry, rw, rh);
  };
  edge(0, 0, 0, depth, 0, 0, w, depth);            // top
  edge(0, h, 0, h - depth, 0, h - depth, w, depth); // bottom
  edge(0, 0, depth, 0, 0, 0, depth, h);            // left
  edge(w, 0, w - depth, 0, w - depth, 0, depth, h); // right
}

let shown = 0;       // overall fade (0 = hidden)
let level = 0;       // smoothed music level
let lastSent = 0, lastSentLevel = -1;
let angle = 0;
let lastLights = 0;

let lastFrameAt = 0;
function frame(now) {
  lastFrameAt = performance.now();
  const w = canvas.width, h = canvas.height;

  // colours ease towards the new album's palette
  for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) colors[i][k] = lerp(colors[i][k], target[i][k], 0.035);

  const playing = np.status === 'playing';
  const presence = playing ? 1 : np.status === 'paused' ? 0.45 : np.status === 'none' ? 0 : 0.35;
  shown = lerp(shown, presence, 0.03);

  let raw = null;
  if (settings.reactive && playing) {
    raw = FOLLOWER ? (performance.now() - followed.at < 1000 ? followed.level : null) : readLevel(now);
  }
  if (raw === null) raw = 0.35 + 0.25 * Math.sin(now / 1600); // breathing when we can't hear the music
  level = raw > level ? lerp(level, raw, 0.55) : lerp(level, raw, 0.12);

  const I = settings.glowIntensity ?? 1;
  const W = settings.glowWidth ?? 1;
  const base = Math.min(w, h);
  const depth = base * (0.085 + 0.075 * level) * W;

  drawMask(w, h, depth);

  angle += 0.0016 + level * 0.004;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, w, h);
  const g = ctx.createConicGradient(angle, w / 2, h / 2);
  g.addColorStop(0, rgba(colors[0], 1));
  g.addColorStop(0.28, rgba(colors[1], 1));
  g.addColorStop(0.55, rgba(colors[2], 1));
  g.addColorStop(0.8, rgba(colors[1], 1));
  g.addColorStop(1, rgba(colors[0], 1));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(mask, 0, 0);

  const alpha = Math.min(1, shown * I * (0.5 + level * 0.55));
  canvas.style.opacity = alpha.toFixed(3);
  rim.style.opacity = Math.min(1, shown * I * (0.35 + level * 0.65)).toFixed(3);
  rim.style.setProperty('--rim', rgba(colors[0], 0.95));

  // share the level with the lyrics screen (~30 fps)
  if (!FOLLOWER && now - lastSent > 33 && Math.abs(level - lastSentLevel) > 0.01) {
    afterglow.level(playing ? level : 0);
    lastSent = now; lastSentLevel = level;
  }
  // colours + level for smart lights (10 times a second)
  if (!FOLLOWER && now - lastLights > 100) {
    lastLights = now;
    afterglow.glowState({ colors: colors.map((c) => c.map((v) => Math.round(v))), level: playing ? level : 0, shown });
  }
  // With the glow switched off the window is hidden and animation frames stop, but the
  // lyrics screen and the room lights still need the music level, so keep ticking.
  if (document.hidden) setTimeout(() => frame(performance.now()), 33);
  else requestAnimationFrame(frame);
}

// ---------- wiring ----------
async function onNowPlaying(next) {
  np = next;
  if (next.thumbnail !== currentArt) {
    currentArt = next.thumbnail;
    const pal = await Palette.from(currentArt);
    target = pal.colors.map((c) => c.slice());
  }
}

afterglow.on('nowplaying', onNowPlaying);
// a frame request made just before the window was hidden never fires: restart the loop
document.addEventListener('visibilitychange', () => {
  if (document.hidden) setTimeout(() => { if (performance.now() - lastFrameAt > 150) frame(performance.now()); }, 200);
});
afterglow.on('settings', (s) => { settings = s; });
if (FOLLOWER) afterglow.on('level', (l) => { followed = { level: l, at: performance.now() }; });

(async () => {
  const init = await afterglow.init();
  settings = init.settings;
  await onNowPlaying(init.nowPlaying);
  if (!FOLLOWER) startAudio();
  requestAnimationFrame(frame);
})();

// Picture for the real Windows lock screen (opt-in): the cover blurred across the screen,
// with the sharp cover below where Windows draws its clock. Called by the main process.
window.composeLockScreen = async (src, W, H, title, artist) => {
  const img = new Image(); img.src = src; await img.decode();
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const s = Math.max(W / img.width, H / img.height) * 1.15;
  x.filter = `blur(${Math.round(H / 18)}px) brightness(0.62) saturate(1.3)`;
  x.drawImage(img, (W - img.width * s) / 2, (H - img.height * s) / 2, img.width * s, img.height * s);
  x.filter = 'none';
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(0,0,0,.25)'); g.addColorStop(0.5, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.45)');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // sharp cover, under the clock Windows draws near the top
  const size = Math.round(H * 0.36), cx = W / 2, top = Math.round(H * 0.44);
  const r = Math.round(size * 0.045);
  x.save();
  x.shadowColor = 'rgba(0,0,0,.55)'; x.shadowBlur = size * 0.12; x.shadowOffsetY = size * 0.03;
  x.beginPath(); x.roundRect(cx - size / 2, top, size, size, r); x.fillStyle = '#000'; x.fill();
  x.restore();
  x.save(); x.beginPath(); x.roundRect(cx - size / 2, top, size, size, r); x.clip();
  x.drawImage(img, cx - size / 2, top, size, size); x.restore();
  x.textAlign = 'center'; x.fillStyle = 'rgba(255,255,255,.95)';
  x.shadowColor = 'rgba(0,0,0,.5)'; x.shadowBlur = 12;
  x.font = `600 ${Math.round(H * 0.026)}px "Segoe UI Variable Display", "Segoe UI", sans-serif`;
  x.fillText(title || '', cx, top + size + H * 0.055, W * 0.8);
  x.fillStyle = 'rgba(255,255,255,.7)';
  x.font = `400 ${Math.round(H * 0.02)}px "Segoe UI Variable Text", "Segoe UI", sans-serif`;
  x.fillText(artist || '', cx, top + size + H * 0.09, W * 0.8);
  return c.toDataURL('image/jpeg', 0.9);
};
