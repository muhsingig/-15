// Dev helper: saves PNG snapshots of the windows so changes can be checked without
// watching the screen. Only loaded when AFTERGLOW_SNAP is set.
// AFTERGLOW_SNAP_STEPS can list extra steps, e.g. "art,glow-off,lyrics".
const fs = require('fs');
const path = require('path');

module.exports = function devsnap(dir, get) {
  fs.mkdirSync(dir, { recursive: true });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const snap = async (win, name) => {
    if (!win || win.isDestroyed()) { console.log('[snap] skipped', name, 'window gone'); return; }
    const capture = win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true });
    const img = await Promise.race([capture, wait(4000).then(() => null)]);
    if (!img || img.isEmpty()) { console.log('[snap] failed', name); return; }
    fs.writeFileSync(path.join(dir, `${name}.png`), img.toPNG());
    console.log('[snap]', name);
  };
  const state = (label) => {
    const { stage } = get();
    if (!stage || stage.isDestroyed()) return;
    stage.webContents.executeJavaScript(`({
      layout: document.body.className,
      title: document.getElementById('title').textContent,
      pos: document.getElementById('pos').textContent,
      active: document.querySelector('.line.active')?.textContent || null,
      level: getComputedStyle(document.documentElement).getPropertyValue('--level')
    })`).then((s) => console.log('[state]', label, JSON.stringify(s))).catch(() => {});
  };
  (async () => {
    const { stage } = get();
    // page errors show up in the dev log
    if (stage) stage.webContents.on('console-message', (_e, level, msg, line, src) => {
      if (level >= 2) console.log('[console]', msg, `${(src || '').split('/').pop()}:${line}`);
    });
    if (stage) stage.setBounds({ width: 1280, height: 760 });
    const startLayout = get().settings.layout;
    if (process.env.AFTERGLOW_SS_PREVIEW) {
      await wait(5000);
      get().screensaver.preview();
      await wait(4000);
      await snap(get().screensaver.window(), 'screensaver');
      console.log('[snap] screensaver still showing:', get().screensaver.isShowing());
      // a key press inside the screensaver should end it (preview never locks)
      await get().screensaver.window()?.webContents.executeJavaScript("document.dispatchEvent(new KeyboardEvent('keydown',{key:'a'}))");
      await wait(800);
      console.log('[test] after key press, showing:', get().screensaver.isShowing());
      // an idle-started screensaver should lock when it ends (AFTERGLOW_NO_LOCK only logs it)
      get().screensaver.show('idle');
      await wait(2500);
      get().screensaver.end('input');
      await wait(800);
      console.log('[test] after idle end, showing:', get().screensaver.isShowing());
      return;
    }
    if (process.env.AFTERGLOW_SNAP_LOCK) {
      // the lock-screen view, a few frames apart so the word constellation can be checked
      const s = get();
      s.settings.layout = 'art'; s.saveSettings();
      const startStyle = s.settings.lockStyle;
      await wait(9000); // first run loads the depth model
      const depth = () => get().stage.webContents.executeJavaScript("document.body.classList.contains('depth-on')").then((d) => console.log('[state] depth-on', d));
      await depth(); await snap(get().stage, 'lock-constellation');
      for (const st of ['pulse', 'karaoke', 'vinyl']) {
        s.settings.lockStyle = st; s.saveSettings();
        await wait(1800); state(st); await snap(get().stage, `lock-${st}`);
      }
      s.settings.lockStyle = startStyle; s.settings.layout = startLayout; s.saveSettings();
      console.log('[snap] done');
      return;
    }
    if (process.env.AFTERGLOW_SNAP_KARAOKE) {
      // karaoke mode a few frames apart, then the lyrics and lock views for the readability checks
      const s = get();
      const js = (code) => get().stage.webContents.executeJavaScript(code);
      const kstate = (label) => js(`({
        rows: [...document.querySelectorAll('.kr-row')].map((r) => ({ cls: r.className, n: r.querySelector('.kr-dots').dataset.n,
          words: r.querySelectorAll('.kw').length, fill: [...r.querySelectorAll('.kw')].map((w) => w.style.getPropertyValue('--p') || '0').join(' ') })),
        note: document.querySelector('.kr-note').textContent,
        sung: getComputedStyle(document.documentElement).getPropertyValue('--k-sung'),
        dim: ['--bg-dim', '--lock-dim', '--k-dim'].map((v) => getComputedStyle(document.documentElement).getPropertyValue(v)).join(' '),
        light: ['bg-light', 'lock-light', 'clock-light'].filter((c) => document.body.classList.contains(c)),
        mean: Contrast.mean().toFixed(2), pal: [1, 2, 3].map((i) => getComputedStyle(document.documentElement).getPropertyValue('--c' + i)).join(' ')
      })`).then((o) => console.log('[state]', label, JSON.stringify(o)));
      s.settings.layout = 'karaoke'; s.saveSettings();
      await wait(10000);
      await js("window.dispatchEvent(new MouseEvent('mousemove')); document.dispatchEvent(new MouseEvent('mousemove'))");
      for (let i = 0; i < 3; i++) { await kstate(`k${i}`); await snap(get().stage, `karaoke-${i}`); await wait(1300); }
      s.settings.layout = 'lyrics'; s.saveSettings();
      await wait(1500); await snap(get().stage, 'read-lyrics');
      s.settings.layout = 'art'; s.saveSettings();
      await wait(5000); await kstate('art');
      console.log('[state] on-light words', await js("document.querySelectorAll('.node.on-light').length + '/' + document.querySelectorAll('.node').length"));
      await snap(get().stage, 'read-lock');
      s.settings.layout = startLayout; s.saveSettings();
      console.log('[snap] done');
      return;
    }
    if (process.env.AFTERGLOW_SNAP_QUIT) {
      // quit like the tray's Quit does, after the lock-screen cover had time to be set
      await wait(+process.env.AFTERGLOW_SNAP_QUIT);
      console.log('[test] quitting');
      require('electron').app.quit();
      return;
    }
    if (process.env.AFTERGLOW_SNAP_STAY) { await wait(+process.env.AFTERGLOW_SNAP_STAY); console.log('[snap] done'); return; }
    if (process.env.AFTERGLOW_SNAP_WINLOCK) {
      // real Windows lock-screen picture: set by the app, held for a read-back, then put back
      await wait(14000);
      console.log('[test] holding for read-back');
      await wait(12000);
      await get().setWinLockCover(false);
      await wait(1500);
      console.log('[snap] done');
      return;
    }
    if (process.env.AFTERGLOW_SNAP_REC) {
      // record a short reel and report where it went
      const s = get();
      await wait(9000);
      const js = (code) => get().stage.webContents.executeJavaScript(code);
      await js('Recorder.start()');
      await wait(1500);
      console.log('[state] recording', await js('Recorder.recording'));
      await wait(7000);
      await js('Recorder.stop()');
      await wait(5000);
      console.log('[snap] done');
      return;
    }
    if (process.env.AFTERGLOW_SNAP_LYRICS) {
      // English meaning under the lines, then the lyrics editor and tap-to-sync
      const s = get();
      s.settings.layout = 'lyrics'; s.settings.lyricsMeaning = true; s.saveSettings();
      await wait(12000);
      state('meaning'); await snap(get().stage, 'meaning');
      const js = (code) => get().stage.webContents.executeJavaScript(code);
      await js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'e',ctrlKey:true}))");
      await wait(800); await snap(get().stage, 'editor-paste');
      await js("document.querySelector('#editor textarea').value = ['first test line', 'second test line', 'third test line'].join(String.fromCharCode(10)); document.querySelector('[data-ed=start]').click()");
      await wait(600); await snap(get().stage, 'editor-sync');
      for (let i = 0; i < 3; i++) { await js("document.querySelector('[data-ed=tap]').click()"); await wait(900); }
      await wait(1500);
      console.log('[state] after sync', JSON.stringify(await js("({note: document.getElementById('lyrics-note').textContent, lines: [...document.querySelectorAll('#lyrics .line')].map(l => l.textContent).slice(0,4), open: LyricsEditor.isOpen()})")));
      await snap(get().stage, 'after-sync');
      await js("afterglow.saveLyrics('')"); // put the downloaded lyrics back
      await wait(2500);
      console.log('[state] after reset', JSON.stringify(await js("[...document.querySelectorAll('#lyrics .line')].length")));
      s.settings.lyricsMeaning = false; s.settings.layout = startLayout; s.saveSettings();
      console.log('[snap] done');
      return;
    }
    await wait(7000);
    state('t7'); await snap(get().stage, 'stage-lyrics-1');
    await wait(4000);
    state('t11'); await snap(get().stage, 'stage-lyrics-2');
    await snap(get().glow, 'glow');
    const s = get();
    s.settings.layout = 'art'; s.saveSettings();
    await wait(1500);
    state('art'); await snap(get().stage, 'stage-art');
    s.settings.layout = startLayout; s.saveSettings();
    console.log('[snap] done');
  })();
};
