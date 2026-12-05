// Screensaver: after a few idle minutes (while music plays), show the cover + clock full screen
// with the edge glow. Any mouse or key input ends it and, if the setting is on, locks the PC,
// so Windows asks for your PIN / password as usual.
//
// Windows doesn't let apps draw on the real lock screen, so this runs *before* the lock:
// the screen stays unlocked while it shows, and locks the moment anyone touches the PC.
const { BrowserWindow, powerMonitor, powerSaveBlocker, screen } = require('electron');
const { spawn } = require('child_process');
const path = require('path');

module.exports = function createScreensaver({ getSettings, getNowPlaying, preload, stageFile, log = () => {} }) {
  let win = null;            // the main screen's window
  let extra = [];           // windows on the other screens
  let blocker = null;
  let shownAt = 0;
  let mode = null;          // 'idle' | 'preview'
  let quietSince = null;    // when the music stopped while showing

  // Dev/testing overrides: AFTERGLOW_SS_SECONDS (start after N idle seconds), AFTERGLOW_NO_LOCK
  const testSeconds = process.env.AFTERGLOW_SS_SECONDS ? Number(process.env.AFTERGLOW_SS_SECONDS) : null;
  const noLock = !!process.env.AFTERGLOW_NO_LOCK;

  const idle = () => { try { return powerMonitor.getSystemIdleTime(); } catch { return 0; } };

  function canStartFromIdle() {
    const s = getSettings();
    if (!s.screensaverMinutes && testSeconds == null) return false;
    const np = getNowPlaying();
    if (np.type === 'video') return false;                       // don't cover a film or YouTube video
    if (s.screensaverOnlyMusic && np.status !== 'playing') return false;
    return true;
  }

  function show(why) {
    if (win && !win.isDestroyed()) return;
    mode = why;
    const d = screen.getPrimaryDisplay();
    win = new BrowserWindow({
      x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height,
      fullscreen: true, frame: false, skipTaskbar: true, show: false,
      backgroundColor: '#000000', alwaysOnTop: true,
      webPreferences: { preload, backgroundThrottling: false }
    });
    win.setAlwaysOnTop(true, 'pop-up-menu'); // the edge glow ('screen-saver' level) stays above it
    // the same view on every other screen
    if (getSettings().allScreens) {
      extra = screen.getAllDisplays().filter((o) => o.id !== d.id).map((o) => {
        const w = new BrowserWindow({
          x: o.bounds.x, y: o.bounds.y, width: o.bounds.width, height: o.bounds.height,
          fullscreen: true, frame: false, skipTaskbar: true, show: false,
          backgroundColor: '#000000', alwaysOnTop: true, focusable: false,
          webPreferences: { preload, backgroundThrottling: false }
        });
        w.setAlwaysOnTop(true, 'pop-up-menu');
        w.loadFile(stageFile, { query: { screensaver: '1', wake: 'wake' } });
        w.once('ready-to-show', () => { if (!w.isDestroyed()) w.showInactive(); });
        return w;
      });
    }
    // tells the page what the bottom hint should say: 'lock' when waking will lock the PC
    const wake = why === 'idle' && getSettings().screensaverLock ? 'lock' : 'wake';
    win.loadFile(stageFile, { query: { screensaver: '1', wake } });
    win.once('ready-to-show', () => { if (win && !win.isDestroyed()) { win.show(); win.focus(); } });
    win.on('closed', () => { win = null; });
    shownAt = Date.now();
    quietSince = null;
    if (blocker == null) blocker = powerSaveBlocker.start('prevent-display-sleep');
    log(`[screensaver] shown (${why})`);
  }

  function lockPc() {
    if (noLock) { log('[screensaver] would lock the PC now (AFTERGLOW_NO_LOCK set)'); return; }
    spawn('rundll32.exe', ['user32.dll,LockWorkStation'], { windowsHide: true, detached: true }).unref();
  }

  // reason: 'input' | 'music-stopped' | 'closed'
  function end(reason) {
    if (!win || win.isDestroyed()) return;
    const s = getSettings();
    const shouldLock = mode === 'idle' && s.screensaverLock;
    log(`[screensaver] ended (${reason})${shouldLock ? ', locking' : ''}`);
    if (shouldLock) lockPc();
    if (blocker != null) { try { powerSaveBlocker.stop(blocker); } catch {} blocker = null; }
    const all = [win, ...extra];
    // Close just after the lock kicks in, so the desktop never flashes up unlocked.
    setTimeout(() => { for (const w of all) if (!w.isDestroyed()) w.destroy(); }, shouldLock ? 400 : 0);
    win = null;
    extra = [];
    mode = null;
  }

  function tick() {
    const s = getSettings();
    if (!win) {
      const after = testSeconds != null ? testSeconds : (s.screensaverMinutes || 0) * 60;
      if (after > 0 && idle() >= after && canStartFromIdle()) show('idle');
      return;
    }
    // Showing: any input anywhere resets Windows' idle clock -> end. A short grace period
    // stops the click on "Preview" itself from closing it straight away.
    if (Date.now() - shownAt > 1500 && idle() === 0) return end('input');
    // Music stopped for 90 s: lock up and let the display go to sleep normally.
    const np = getNowPlaying();
    if (np.status !== 'playing') {
      quietSince = quietSince || Date.now();
      if (Date.now() - quietSince > 90000) end('music-stopped');
    } else quietSince = null;
  }

  setInterval(tick, 250);

  return {
    show,
    end,
    preview: () => show('preview'),
    window: () => (win && !win.isDestroyed() ? win : null),
    windows: () => [win, ...extra].filter((w) => w && !w.isDestroyed()),
    isShowing: () => !!(win && !win.isDestroyed())
  };
};
