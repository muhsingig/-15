// Afterglow — main process.
// Runs the Windows now-playing reader, fetches synced lyrics, and drives two windows:
//   stage: full-screen album art + lyrics (the "Verci" look)
//   glow:  transparent, click-through overlay that lights the screen edges (the "Lumn" look)
const {
  app, BrowserWindow, Tray, Menu, ipcMain, screen, globalShortcut,
  nativeImage, session, desktopCapturer, Notification, shell
} = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const lyrics = require('./lyrics');
const cover = require('./cover');
const createScreensaver = require('./screensaver');
const { makeIconPng } = require('./icon');
const { createLights } = require('./lights');
const { createRemote } = require('./remote');
const translate = require('./translate');

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
// Dev snapshots must keep painting even when other windows cover the app.
if (process.env.AFTERGLOW_SNAP) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

const HELPER = app.isPackaged
  ? path.join(process.resourcesPath, 'helper', 'nowplaying.ps1')
  : (process.env.AFTERGLOW_FAKE_HELPER || path.join(__dirname, '..', 'helper', 'nowplaying.ps1')); // dev tests can feed a scripted song

// ---------- settings ----------
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const DEFAULTS = {
  glow: true,          // edge glow overlay on
  glowIntensity: 1,    // 0.5 .. 1.6
  glowWidth: 1,        // 0.6 .. 1.8
  reactive: true,      // pulse with the music
  layout: 'lyrics',    // 'lyrics' | 'art'
  lyricsOffsetMs: 0,
  lyricsScript: 'original', // 'original' | 'latin' (Hindi lyrics in English letters)
  lockLyrics: true,    // lyrics on the lock-screen view
  lockStyle: 'constellation', // 'constellation' | 'pulse' | 'karaoke' | 'vinyl'
  lockDepth: true,     // people in the cover stand in front of the clock
  lockMotion: true,    // the cover drifts and zooms slowly
  lyricsMeaning: false, // English meaning under Hindi lines
  screensaverMinutes: 5,      // 0 = off
  screensaverLock: true,      // lock the PC when the screensaver ends
  screensaverOnlyMusic: true, // only start while music is playing
  allScreens: true,           // glow and screensaver on every monitor
  winLockCover: false,        // album cover on the real Windows lock screen (asks Windows to change it)
  phoneScreen: false,         // serve the lyrics / lock screen to phones on the Wi-Fi
  lightsSync: false,          // room lights follow the glow
  lights: { wiz: [], govee: [], hue: null } // found on the Wi-Fi (see lights.js)
};
let settings = { ...DEFAULTS };
try { settings = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch {}
let meaningWasOn = settings.lyricsMeaning;
function saveSettings() {
  try { fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch {}
  broadcast('settings', settings);
  refreshTray();
  if (settings.lyricsMeaning && !meaningWasOn) addMeanings(); // switched on: translate the current song
  meaningWasOn = settings.lyricsMeaning;
}

// ---------- windows ----------
let stage = null;
let glow = null;           // glow on the main screen (it listens to the audio)
const glows = new Map();   // display id -> glow window, one per screen
let tray = null;
let screensaver = null;

function send(w, channel, payload) {
  if (!w || w.isDestroyed() || w.webContents.isCrashed() || w.webContents.isLoading()) return;
  try { w.webContents.send(channel, payload); } catch {}
}
function broadcast(channel, payload) {
  for (const w of [stage, ...glows.values(), ...(screensaver ? screensaver.windows() : [])]) send(w, channel, payload);
  if (remote) remote.push(channel, channel === 'settings' ? publicSettings() : payload);
}
// what phones get to see (no light pairing keys, no link code)
function publicSettings() {
  const { lights: _l, remoteToken: _t, ...rest } = settings;
  return rest;
}
// If a window's page ever dies, bring it straight back.
function watchCrashes(w, name) {
  w.webContents.on('render-process-gone', (_e, details) => {
    console.error(`[${name}] renderer gone:`, details.reason, details.exitCode);
    if (!w.isDestroyed() && details.reason !== 'clean-exit') setTimeout(() => !w.isDestroyed() && w.reload(), 500);
  });
}

function createStage() {
  if (stage && !stage.isDestroyed()) { stage.show(); stage.focus(); return; }
  stage = new BrowserWindow({
    width: 1280, height: 800, minWidth: 720, minHeight: 480,
    backgroundColor: '#000000',
    frame: false,
    title: 'Afterglow',
    icon: iconImage(256),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false }
  });
  stage.loadFile(path.join(__dirname, 'stage', 'index.html'));
  watchCrashes(stage, 'stage');
  stage.on('close', () => console.log('[stage] close requested'));
  stage.on('closed', () => { stage = null; });
}

function createGlow(d, follower) {
  const win = new BrowserWindow({
    x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height,
    transparent: true, frame: false, resizable: false, movable: false,
    skipTaskbar: true, focusable: false, hasShadow: false, show: false,
    alwaysOnTop: true, fullscreenable: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true);
  win.setVisibleOnAllWorkspaces(true);
  win.loadFile(path.join(__dirname, 'glow', 'index.html'), follower ? { query: { follower: '1' } } : undefined);
  watchCrashes(win, 'glow');
  win.webContents.once('did-finish-load', () => { if (settings.glow && !win.isDestroyed()) win.showInactive(); });
  return win;
}

// One glow per screen (or just the main one). Rebuilt when screens are added or moved.
function syncGlows() {
  const primary = screen.getPrimaryDisplay();
  const wanted = settings.allScreens ? screen.getAllDisplays() : [primary];
  const ids = new Set(wanted.map((d) => d.id));
  for (const [id, w] of glows) {
    if (!ids.has(id) || w.isDestroyed()) { if (!w.isDestroyed()) w.destroy(); glows.delete(id); }
  }
  for (const d of wanted) {
    const isMain = d.id === primary.id;
    let w = glows.get(d.id);
    // the main screen's glow must be the audio listener; rebuild if the main screen changed
    if (w && (w.__follower === isMain)) { w.destroy(); glows.delete(d.id); w = null; }
    if (!w) { w = createGlow(d, !isMain); w.__follower = !isMain; glows.set(d.id, w); }
    else w.setBounds(d.bounds);
  }
  glow = glows.get(primary.id) || null;
}
function createGlows() {
  syncGlows();
  let t;
  const later = () => { clearTimeout(t); t = setTimeout(syncGlows, 400); };
  screen.on('display-metrics-changed', later);
  screen.on('display-added', later);
  screen.on('display-removed', later);
}

function setGlow(on) {
  settings.glow = on;
  for (const w of glows.values()) {
    if (w.isDestroyed()) continue;
    if (on) { w.showInactive(); w.setAlwaysOnTop(true, 'screen-saver'); } else w.hide();
  }
  saveSettings();
}

function notify(body) {
  try { new Notification({ title: 'Afterglow', body, icon: iconImage(64) }).show(); } catch {}
  console.log('[notify]', body);
}

// ---------- room lights ----------
let lights = null;
let lightsBusy = false;
const lightCount = () => {
  const l = settings.lights || {};
  return (l.wiz || []).length + (l.govee || []).length + ((l.hue && l.hue.lights) || []).length;
};
async function findLights() {
  if (lightsBusy) return;
  lightsBusy = true;
  try {
    const { wiz, govee, bridges } = await lights.discover();
    const l = settings.lights = { wiz: [], govee: [], hue: null, ...settings.lights };
    l.wiz = [...new Set([...l.wiz, ...wiz.map((d) => d.ip)])];
    l.govee = [...new Set([...l.govee, ...govee.map((d) => d.ip)])];
    l.bridges = bridges;
    const parts = [];
    if (wiz.length) parts.push(`${wiz.length} WiZ`);
    if (govee.length) parts.push(`${govee.length} Govee`);
    if (bridges.length && !(l.hue && l.hue.user)) parts.push(`a Hue bridge (press its button, then "Pair Philips Hue")`);
    if (parts.length && lightCount()) settings.lightsSync = true;
    saveSettings();
    notify(parts.length ? `Found ${parts.join(', ')}.` : 'No lights found. WiZ needs to be on the same Wi-Fi; Govee needs "LAN Control" switched on in the Govee app.');
  } finally { lightsBusy = false; }
}
async function pairHue() {
  const l = settings.lights = { wiz: [], govee: [], hue: null, ...settings.lights };
  let bridges = l.bridges || [];
  if (!bridges.length) bridges = (await lights.discover()).bridges;
  if (!bridges.length) { notify('No Philips Hue bridge found on this network.'); return; }
  for (const ip of bridges) {
    const r = await lights.pairHue(ip);
    if (r.ok) {
      l.hue = r.hue; settings.lightsSync = true; saveSettings();
      notify(`Paired with the Hue bridge: ${r.hue.lights.length} colour lights.`);
      return;
    }
    notify(`Hue: ${r.error}. Press the round button on the bridge, then try again within 30 seconds.`);
  }
}

// ---------- Windows lock screen (opt-in) ----------
// While music plays, the real Windows lock screen shows the cover. The picture that was
// there before is saved first (original.jpg) and put back when the music stops for a while,
// when Afterglow quits, when Windows shuts down / signs out, and when the option is switched
// off. Windows keeps a lock-screen picture until someone changes it, so Afterglow has to.
// original.jpg exists exactly while the cover is on the lock screen.
const LOCK_PS = app.isPackaged
  ? path.join(process.resourcesPath, 'helper', 'lockscreen.ps1')
  : path.join(__dirname, '..', 'helper', 'lockscreen.ps1');
const lockDir = () => path.join(app.getPath('userData'), 'lockscreen');
function runLockPs(args) {
  return new Promise((resolve) => {
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', LOCK_PS, ...args], { windowsHide: true });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.on('close', () => resolve(out.trim()));
    p.on('error', () => resolve('error: could not start PowerShell'));
  });
}
async function asDataUrl(src) {
  if (src.startsWith('data:')) return src;
  const r = await fetch(src);
  const b = Buffer.from(await r.arrayBuffer());
  return `data:${r.headers.get('content-type') || 'image/jpeg'};base64,${b.toString('base64')}`;
}
let winLockKey = '', winLockTimer = null, winLockFlip = false, winLockStopTimer = null;
let winLockQueue = Promise.resolve(); // set / restore run one at a time
const winLockOrig = () => path.join(lockDir(), 'original.jpg');
const WINLOCK_STOP_MS = +process.env.AFTERGLOW_WINLOCK_STOP_MS || 60 * 1000; // paused or nothing playing this long: put the old picture back
function queueWinLock() {
  if (nowPlaying.status !== 'playing') {
    clearTimeout(winLockTimer); winLockTimer = null;
    if (!winLockStopTimer && fs.existsSync(winLockOrig())) {
      winLockStopTimer = setTimeout(() => { winLockStopTimer = null; if (nowPlaying.status !== 'playing') restoreWinLock('music stopped'); }, WINLOCK_STOP_MS);
    }
    return;
  }
  clearTimeout(winLockStopTimer); winLockStopTimer = null;
  if (!settings.winLockCover || !nowPlaying.thumbnail) return;
  if (winLockTimer) return;
  winLockTimer = setTimeout(() => { winLockQueue = winLockQueue.then(updateWinLock); }, 4000); // wait for the cover to settle
}
function restoreWinLock(why) {
  clearTimeout(winLockTimer); winLockTimer = null;
  clearTimeout(winLockStopTimer); winLockStopTimer = null;
  winLockKey = '';
  winLockQueue = winLockQueue.then(async () => {
    const orig = winLockOrig();
    if (!fs.existsSync(orig) || process.env.AFTERGLOW_WINLOCK_DRY) return false;
    const out = await runLockPs(['-Image', orig]);
    if (!out.startsWith('ok')) { console.error('[winlock] restore', out); return false; }
    try { fs.unlinkSync(orig); } catch {}
    console.log('[winlock] restored', why ? `(${why})` : '');
    return true;
  });
  return winLockQueue;
}
async function updateWinLock() {
  winLockTimer = null;
  const art = nowPlaying.thumbnail;
  if (!settings.winLockCover || nowPlaying.status !== 'playing' || !art || !glow || glow.isDestroyed()) return;
  const key = `${nowPlaying.key}|${art.length}|${art.slice(-48)}`;
  if (key === winLockKey) return;
  winLockKey = key;
  try {
    const d = screen.getPrimaryDisplay();
    const W = Math.round(d.size.width * d.scaleFactor), H = Math.round(d.size.height * d.scaleFactor);
    const data = await asDataUrl(art);
    const args = [data, W, H, nowPlaying.title || '', nowPlaying.artist || ''].map((v) => JSON.stringify(v)).join(',');
    const jpg = await glow.webContents.executeJavaScript(`composeLockScreen(${args})`);
    fs.mkdirSync(lockDir(), { recursive: true });
    winLockFlip = !winLockFlip; // a new file name each time, or Windows keeps showing its cached copy
    const file = path.join(lockDir(), winLockFlip ? 'cover-a.jpg' : 'cover-b.jpg');
    fs.writeFileSync(file, Buffer.from(jpg.split(',')[1], 'base64'));
    if (process.env.AFTERGLOW_WINLOCK_DRY) { console.log('[winlock] would set', file); return; }
    const out = await runLockPs(['-Image', file, '-SaveOriginal', path.join(lockDir(), 'original.jpg')]);
    if (!out.startsWith('ok')) console.error('[winlock]', out);
    else console.log('[winlock] set', path.basename(file));
  } catch (e) { console.error('[winlock]', e.message); }
}
async function setWinLockCover(on) {
  settings.winLockCover = on;
  saveSettings();
  if (on) {
    winLockKey = '';
    queueWinLock();
    notify('The Windows lock screen will show the album cover while music plays. Untick it in the tray to get your old picture back.');
    return;
  }
  if (await restoreWinLock('switched off')) notify('Your old lock-screen picture is back.');
}

// ---------- phone screen ----------
let remote = null;
let phoneWin = null;
async function startPhone() {
  if (!settings.remoteToken) settings.remoteToken = require('crypto').randomBytes(12).toString('hex');
  const info = await remote.start(settings.remoteToken, process.env.AFTERGLOW_REMOTE_HOST);
  settings.phoneScreen = !!info;
  saveSettings();
  return info;
}
function stopPhone() {
  remote.stop();
  settings.phoneScreen = false;
  saveSettings();
  if (phoneWin && !phoneWin.isDestroyed()) phoneWin.close();
}
async function showPhone() {
  const info = await startPhone();
  if (!info) { notify('Could not start the phone screen (the network port is busy).'); return; }
  const qr = await require('qrcode').toDataURL(info.url, { margin: 1, width: 360, color: { dark: '#000000', light: '#ffffff' } });
  const html = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>Afterglow on your phone</title>
<style>body{margin:0;background:#0b0b0d;color:#f2f2f2;font:15px/1.5 "Segoe UI",sans-serif;display:grid;place-items:center;height:100vh;text-align:center}
img{width:260px;height:260px;border-radius:14px;background:#fff;padding:10px}h1{font-size:19px;font-weight:600;margin:18px 0 4px}
p{margin:4px 24px;color:#a9a9b2}code{display:block;margin:12px 20px 0;color:#ffb38a;font-size:12.5px;word-break:break-all;user-select:all}</style>
<div><img src="${qr}" alt=""><h1>Scan with your phone camera</h1>
<p>Your phone must be on the same Wi-Fi as this PC. If Windows asks about the firewall, allow Afterglow on private networks.</p>
<code>${info.url}</code></div>`;
  if (phoneWin && !phoneWin.isDestroyed()) phoneWin.close();
  phoneWin = new BrowserWindow({ width: 420, height: 560, resizable: false, autoHideMenuBar: true, title: 'Afterglow on your phone', icon: iconImage(256), backgroundColor: '#0b0b0d' });
  phoneWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  phoneWin.on('closed', () => { phoneWin = null; });
}

// ---------- updates ----------
// Installed copies check for a new version a few times a day and install it on the next
// quit. This only works once releases are published (see "Updates" in the README); until
// then the check quietly finds nothing.
let updater = null;
let updateState = '';
function setUpUpdates() {
  if (!app.isPackaged) return;
  try {
    updater = require('electron-updater').autoUpdater;
  } catch { return; }
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.logger = null;
  updater.on('update-available', (i) => { updateState = `Downloading ${i.version}…`; refreshTray(); });
  updater.on('update-downloaded', (i) => {
    updateState = `Restart to update to ${i.version}`; refreshTray();
    notify(`Afterglow ${i.version} is ready. It installs when you quit, or pick "Restart to update" in the tray.`);
  });
  updater.on('update-not-available', () => { updateState = ''; refreshTray(); });
  updater.on('error', () => { updateState = ''; refreshTray(); });
  const check = () => updater.checkForUpdates().catch(() => {});
  setTimeout(check, 60 * 1000);
  setInterval(check, 6 * 60 * 60 * 1000);
}
async function checkForUpdatesNow() {
  if (!updater) { notify('Updates only work in the installed app.'); return; }
  try {
    const r = await updater.checkForUpdates();
    if (!r || !r.isUpdateAvailable) notify(`You have the newest Afterglow (${app.getVersion()}).`);
  } catch { notify('Could not check for updates (no update server set up, or offline).'); }
}

// ---------- tray ----------
const iconCache = {};
function iconImage(size) {
  if (!iconCache[size]) iconCache[size] = nativeImage.createFromBuffer(makeIconPng(size));
  return iconCache[size];
}

function refreshTray() {
  if (!tray) return;
  const level = (label, key, value) => ({
    label, type: 'radio', checked: Math.abs(settings[key] - value) < 0.01,
    click: () => { settings[key] = value; saveSettings(); }
  });
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open lyrics screen', click: createStage },
    { type: 'separator' },
    { label: 'Edge glow', type: 'checkbox', checked: settings.glow, click: (i) => setGlow(i.checked) },
    { label: 'Pulse with the music', type: 'checkbox', checked: settings.reactive,
      click: (i) => { settings.reactive = i.checked; saveSettings(); } },
    { label: 'Screensaver', submenu: [
      ...[0, 2, 5, 10, 15].map((min) => ({
        label: min ? `After ${min} minutes idle` : 'Off', type: 'radio', checked: (settings.screensaverMinutes || 0) === min,
        click: () => { settings.screensaverMinutes = min; saveSettings(); }
      })),
      { type: 'separator' },
      { label: 'Lock PC when it ends', type: 'checkbox', checked: settings.screensaverLock,
        click: (i) => { settings.screensaverLock = i.checked; saveSettings(); } },
      { label: 'Only while music is playing', type: 'checkbox', checked: settings.screensaverOnlyMusic,
        click: (i) => { settings.screensaverOnlyMusic = i.checked; saveSettings(); } },
      { type: 'separator' },
      { label: 'Preview now (move the mouse to close)', click: () => screensaver && screensaver.preview() }
    ] },
    { label: 'Phone as a second screen', submenu: [
      { label: 'Show the QR code…', click: showPhone },
      { label: 'On', type: 'checkbox', checked: !!settings.phoneScreen,
        click: (i) => (i.checked ? startPhone() : stopPhone()) },
      { label: 'New link (old ones stop working)', enabled: !!settings.remoteToken,
        click: () => { const was = settings.phoneScreen; remote.stop(); settings.remoteToken = ''; if (was) showPhone(); else saveSettings(); } }
    ] },
    { label: 'Album cover on the Windows lock screen', type: 'checkbox', checked: !!settings.winLockCover,
      click: (i) => setWinLockCover(i.checked) },
    { label: 'Hindi lyrics in English letters', type: 'checkbox', checked: settings.lyricsScript === 'latin',
      click: (i) => { settings.lyricsScript = i.checked ? 'latin' : 'original'; saveSettings(); } },
    { label: 'Use every screen (glow + screensaver)', type: 'checkbox', checked: settings.allScreens,
      click: (i) => { settings.allScreens = i.checked; saveSettings(); syncGlows(); } },
    { label: 'Room lights', submenu: [
      { label: lightCount() ? `Sync ${lightCount()} light${lightCount() === 1 ? '' : 's'} with the music` : 'Sync lights with the music',
        type: 'checkbox', checked: !!settings.lightsSync, enabled: lightCount() > 0,
        click: (i) => { settings.lightsSync = i.checked; saveSettings(); } },
      { type: 'separator' },
      { label: 'Find WiZ / Govee lights on my Wi-Fi', click: findLights },
      { label: 'Pair Philips Hue (press the bridge button first)', click: pairHue },
      { label: 'Forget my lights', enabled: lightCount() > 0,
        click: () => { settings.lights = { wiz: [], govee: [], hue: null }; settings.lightsSync = false; saveSettings(); } }
    ] },
    { label: 'Glow brightness', submenu: [
      level('Soft', 'glowIntensity', 0.6), level('Normal', 'glowIntensity', 1), level('Bright', 'glowIntensity', 1.4)
    ] },
    { label: 'Glow size', submenu: [
      level('Thin', 'glowWidth', 0.65), level('Normal', 'glowWidth', 1), level('Wide', 'glowWidth', 1.6)
    ] },
    { type: 'separator' },
    { label: 'Start with Windows', type: 'checkbox',
      checked: app.getLoginItemSettings().openAtLogin,
      click: (i) => app.setLoginItemSettings({ openAtLogin: i.checked, args: ['--background'] }) },
    updateState.startsWith('Restart')
      ? { label: updateState, click: () => { app.isQuitting = true; updater.quitAndInstall(true, true); } }
      : { label: updateState || `Check for updates (version ${app.getVersion()})`, enabled: !updateState, click: checkForUpdatesNow },
    { label: 'Quit Afterglow', click: () => { app.isQuitting = true; app.quit(); } }
  ]));
}

function createTray() {
  tray = new Tray(iconImage(32));
  tray.setToolTip('Afterglow');
  tray.on('click', createStage);
  refreshTray();
}

// ---------- now playing ----------
let nowPlaying = { status: 'none' };
let lastThumb = null;
let helper = null;
let currentTrackKey = '';
let currentLyrics = null;

function startHelper() {
  helper = spawn('powershell.exe',
    ['-MTA', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', HELPER],
    { windowsHide: true });
  let buf = '';
  helper.stdout.setEncoding('utf8');
  helper.stdout.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) handleHelperLine(line);
    }
  });
  helper.stderr.on('data', (d) => console.error('[helper]', String(d)));
  helper.on('exit', (code) => {
    helper = null;
    if (!app.isQuitting) setTimeout(startHelper, 1500); // restart if it ever dies
  });
}

// ---------- cover art ----------
// The player's own cover is used when it's a proper square album cover. If it sends none,
// a tiny one, or a wide video thumbnail (YouTube), the real cover is looked up instead.
let lookupThumb = null;   // cover found online for the current song
let lookupStarted = false;
let lookupTimer = null;
const artCheck = { src: null, good: false, logo: false };
function checkArt(dataUrl) {
  if (artCheck.src === dataUrl) return artCheck;
  const img = nativeImage.createFromDataURL(dataUrl);
  const { width, height } = img.getSize();
  // Album covers are opaque. A picture with see-through corners is an app logo, e.g. the
  // Chrome/Edge icon a browser shows while the page hasn't sent its artwork yet.
  let logo = false;
  if (width > 0) {
    const px = img.toBitmap(); // BGRA
    const alpha = (x, y) => px[(y * width + x) * 4 + 3];
    const w = width - 1, h = height - 1;
    logo = [alpha(0, 0), alpha(w, 0), alpha(0, h), alpha(w, h)].filter((a) => a < 200).length >= 3;
  }
  const good = !logo && width > 0 && Math.abs(width / height - 1) < 0.08 && Math.min(width, height) >= 300;
  Object.assign(artCheck, { src: dataUrl, good, logo });
  return artCheck;
}
const isGoodArt = (dataUrl) => !!dataUrl && checkArt(dataUrl).good;
const isLogo = (dataUrl) => !!dataUrl && checkArt(dataUrl).logo;
function chosenArt() {
  if (isGoodArt(lastThumb)) return lastThumb;
  if (lookupThumb) return lookupThumb;
  return isLogo(lastThumb) ? null : lastThumb; // no cover beats a browser logo
}
function maybeLookUpCover(track, key) {
  if (!key || lookupStarted || lookupTimer || isGoodArt(lastThumb)) return;
  // Give the player a moment: many send the title first and the artwork just after.
  lookupTimer = setTimeout(async () => {
    lookupTimer = null;
    if (key !== currentTrackKey || isGoodArt(lastThumb) || lookupStarted) return;
    lookupStarted = true;
    let country = 'US';
    try { country = app.getLocaleCountryCode() || 'US'; } catch {}
    const art = await cover.find(track, app.getPath('userData'), country);
    if (process.env.AFTERGLOW_SNAP) console.log('[cover]', art ? 'found' : 'no match', 'for', key);
    if (key !== currentTrackKey || !art) return;
    lookupThumb = art;
    if (process.env.AFTERGLOW_SNAP) console.log('[cover] using looked-up cover for', key);
    if (!isGoodArt(lastThumb)) {
      nowPlaying = { ...nowPlaying, thumbnail: chosenArt() };
      broadcast('nowplaying', nowPlaying);
      queueWinLock();
    }
  }, 900);
}

function handleHelperLine(line) {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.status === 'error') { console.error('[helper]', msg.message); return; }
  if (msg.thumbnail !== undefined) lastThumb = msg.thumbnail;
  const key = msg.status === 'none' ? '' : `${msg.artist}|${msg.title}`;
  if (key !== currentTrackKey) {
    if (process.env.AFTERGLOW_SNAP) console.log('[track]', JSON.stringify(key), msg.status);
    currentTrackKey = key;
    currentTrack = msg;
    if (!msg.thumbnail) lastThumb = null;
    lookupThumb = null; lookupStarted = false; clearTimeout(lookupTimer); lookupTimer = null;
    currentLyrics = null;
    broadcast('lyrics', { key, state: key ? 'loading' : 'none' });
    if (key) loadLyrics(msg, key);
  }
  maybeLookUpCover(msg, key);
  nowPlaying = { ...msg, thumbnail: chosenArt(), key };
  broadcast('nowplaying', nowPlaying);
  queueWinLock();
}

let currentTrack = null; // the player's details for the current song
async function loadLyrics(track, key) {
  const result = await lyrics.find(track, app.getPath('userData'));
  if (key !== currentTrackKey) return; // song changed while we were fetching
  currentLyrics = { key, ...result };
  if (process.env.AFTERGLOW_SNAP) console.log('[lyrics] ready', key, result.state, result.lines?.[0]?.text);
  broadcast('lyrics', currentLyrics);
  addMeanings();
}
// English meaning under each line (setting: lyricsMeaning), added once the lyrics are up
async function addMeanings() {
  const cur = currentLyrics;
  if (!settings.lyricsMeaning || !cur || !cur.lines || !cur.lines.length || cur.meanings) return;
  const lines = await translate.addMeanings(cur.key + (cur.mine ? '|mine' + cur.lines.length : ''), cur.lines, app.getPath('userData'));
  if (process.env.AFTERGLOW_SNAP) console.log('[meaning]', cur.key, lines.filter((l) => l.meaning).length, 'of', lines.length);
  if (currentLyrics !== cur || !lines.some((l) => l.meaning)) return;
  currentLyrics = { ...cur, lines, meanings: true };
  broadcast('lyrics', currentLyrics);
}

function mediaCommand(cmd) {
  if (!['toggle', 'next', 'prev', 'back10', 'fwd10'].includes(cmd)) return;
  spawn('powershell.exe',
    ['-MTA', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', HELPER, '-Command', cmd],
    { windowsHide: true });
}

// ---------- ipc ----------
ipcMain.handle('init', () => ({ nowPlaying, lyrics: currentLyrics, settings }));
ipcMain.on('media', (_e, cmd) => mediaCommand(cmd));
ipcMain.on('set', (_e, patch) => {
  if ('glow' in patch) { setGlow(!!patch.glow); delete patch.glow; }
  Object.assign(settings, patch);
  saveSettings();
});
// your own lyrics for the current song (empty text = go back to the downloaded ones)
ipcMain.handle('save-lyrics', async (_e, text) => {
  if (!currentTrack || !currentTrackKey) return false;
  lyrics.setUser(currentTrack, String(text || ''), app.getPath('userData'));
  await loadLyrics(currentTrack, currentTrackKey);
  return true;
});
// reels recorded on the lyrics screen (R) go to Videos\Afterglow
ipcMain.handle('save-recording', async (_e, bytes, ext, title) => {
  try {
    const dir = path.join(app.getPath('videos'), 'Afterglow');
    fs.mkdirSync(dir, { recursive: true });
    const safe = String(title || 'Afterglow').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 60) || 'Afterglow';
    const d = new Date(), p2 = (n) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}.${p2(d.getMinutes())}.${p2(d.getSeconds())}`;
    const file = path.join(dir, `${safe} ${stamp}.${ext === 'mp4' ? 'mp4' : 'webm'}`);
    fs.writeFileSync(file, Buffer.from(bytes));
    if (!process.env.AFTERGLOW_SNAP) shell.showItemInFolder(file);
    console.log('[recorder] saved', file);
    return file;
  } catch (e) { console.error('[recorder]', e.message); return null; }
});
ipcMain.on('screensaver-wake', () => { if (screensaver) screensaver.end('input'); });
ipcMain.on('level', (_e, level) => {
  send(stage, 'level', level);
  if (remote) remote.push('level', level);
  for (const w of glows.values()) if (w !== glow) send(w, 'level', level);
  if (screensaver) for (const w of screensaver.windows()) send(w, 'level', level);
});
ipcMain.on('beat', () => {
  send(stage, 'beat');
  if (remote) remote.push('beat');
  if (screensaver) for (const w of screensaver.windows()) send(w, 'beat');
});
let glowState = { colors: [], level: 0, shown: 0 };
ipcMain.on('glow-state', (_e, s) => { glowState = s; });
ipcMain.on('window', (e, action) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w) return;
  if (action === 'fullscreen') w.setFullScreen(!w.isFullScreen());
  if (action === 'exit-fullscreen') w.setFullScreen(false);
  if (action === 'minimize') w.minimize();
  if (action === 'close') w.close();
});

// ---------- app ----------
app.whenReady().then(() => {
  // The glow window listens to system audio (loopback) so it can pulse with the music.
  // Nothing is recorded or sent anywhere; it only reads loudness levels.
  session.defaultSession.setDisplayMediaRequestHandler((_req, callback) => {
    desktopCapturer.getSources({ types: ['screen'] })
      .then((sources) => callback({ video: sources[0], audio: 'loopback' }))
      .catch(() => callback({}));
  });

  // Installed app, first launch: start with Windows (quietly, in the tray) so the glow and
  // screensaver are always ready. Untick "Start with Windows" in the tray menu to turn it off.
  if (app.isPackaged && !settings.firstRunDone) {
    try { app.setLoginItemSettings({ openAtLogin: true, args: ['--background'] }); } catch {}
    settings.firstRunDone = true;
    saveSettings();
  }

  screensaver = createScreensaver({
    getSettings: () => settings,
    getNowPlaying: () => nowPlaying,
    preload: path.join(__dirname, 'preload.js'),
    stageFile: path.join(__dirname, 'stage', 'index.html'),
    log: (msg) => console.log(msg)
  });
  lights = createLights({ getSettings: () => settings, getGlowState: () => glowState, log: (m) => console.log(m) });
  lights.start();
  remote = createRemote({
    srcDir: __dirname,
    mediapipeDir: path.join(__dirname, '..', 'node_modules', '@mediapipe', 'selfie_segmentation'),
    getState: () => ({ nowPlaying, lyrics: currentLyrics, settings: publicSettings() }),
    onMedia: mediaCommand,
    onSet: (patch) => {
      if ('glow' in patch) { setGlow(!!patch.glow); delete patch.glow; }
      Object.assign(settings, patch);
      saveSettings();
    },
    log: (m) => console.log(m)
  });
  if (settings.phoneScreen) startPhone();
  createTray();
  setUpUpdates();
  createGlows();
  startHelper();
  if (!process.argv.includes('--background')) createStage();

  globalShortcut.register('Control+Alt+G', () => setGlow(!settings.glow));
  globalShortcut.register('Control+Alt+L', createStage);

  // Dev only: AFTERGLOW_SNAP=<folder> saves screenshots of both windows for checking.
  if (process.env.AFTERGLOW_SNAP) require('./devsnap')(process.env.AFTERGLOW_SNAP, () => ({ stage, glow, settings, saveSettings, screensaver, setWinLockCover }));
});

app.on('second-instance', createStage);
app.on('window-all-closed', (e) => { /* keep running in the tray */ });
let quitReady = false;
app.on('before-quit', (e) => {
  app.isQuitting = true;
  if (helper) helper.kill();
  // put the user's own lock-screen picture back before going (at most ~8 s)
  if (!quitReady && fs.existsSync(winLockOrig()) && !process.env.AFTERGLOW_WINLOCK_DRY) {
    e.preventDefault();
    quitReady = true;
    Promise.race([restoreWinLock('quitting'), new Promise((r) => setTimeout(r, 8000))]).finally(() => app.quit());
  }
});
// Windows shutting down or signing out doesn't wait for promises: restore synchronously.
function restoreWinLockNow() {
  const orig = winLockOrig();
  if (!fs.existsSync(orig) || process.env.AFTERGLOW_WINLOCK_DRY) return;
  try {
    const r = require('child_process').spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', LOCK_PS, '-Image', orig], { windowsHide: true, timeout: 6000 });
    if (String(r.stdout || '').trim().startsWith('ok')) fs.unlinkSync(orig);
  } catch {}
}
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('browser-window-created', (_e, w) => w.on('session-end', restoreWinLockNow));
