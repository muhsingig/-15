// Stand-in for the desktop app's bridge when the page is opened on a phone: talks to the
// PC over the Wi-Fi (Server-Sent Events in, small POSTs out). Loaded before stage.js.
(() => {
  const handlers = {};
  let offset = 0;          // phone clock minus PC clock, so lyric timing matches the PC
  let lastSettings = null;
  const local = { layout: 'art' }; // the phone's own choices; it opens on the lock screen
  try { Object.assign(local, JSON.parse(localStorage.getItem('afterglow-local') || '{}')); } catch {}

  const fixClock = (now) => { if (now) offset = Date.now() - now; };
  const fixNp = (np) => (np && np.updatedAtMs ? { ...np, updatedAtMs: np.updatedAtMs + offset } : np);
  const withLocal = (s) => (s ? { ...s, ...local } : s);
  const emit = (ch, payload) => (handlers[ch] || []).forEach((fn) => fn(payload));

  function connect() {
    const es = new EventSource('/events');
    es.addEventListener('hello', (e) => fixClock(JSON.parse(e.data).now));
    for (const ch of ['nowplaying', 'lyrics', 'settings', 'level', 'beat']) {
      es.addEventListener(ch, (e) => {
        const { now, payload } = JSON.parse(e.data);
        if (ch !== 'level') fixClock(now);
        if (ch === 'nowplaying') emit(ch, fixNp(payload));
        else if (ch === 'settings') { lastSettings = payload; emit(ch, withLocal(payload)); }
        else emit(ch, payload);
      });
    }
    es.onerror = () => { document.body.classList.add('offline'); };
    es.onopen = () => { document.body.classList.remove('offline'); };
  }

  const post = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});

  window.afterglow = {
    init: async () => {
      const r = await fetch('/init').then((x) => x.json());
      fixClock(r.now);
      lastSettings = r.settings;
      connect();
      return { nowPlaying: fixNp(r.nowPlaying), lyrics: r.lyrics, settings: withLocal(r.settings) };
    },
    on: (ch, fn) => { (handlers[ch] = handlers[ch] || []).push(fn); },
    media: (cmd) => post('/media', { cmd }),
    set: (patch) => {
      const shared = {};
      for (const [k, v] of Object.entries(patch)) {
        if (k === 'layout' || k === 'lockStyle') local[k] = v; else shared[k] = v;
      }
      localStorage.setItem('afterglow-local', JSON.stringify(local));
      if (Object.keys(shared).length) post('/set', shared);
      if (lastSettings) emit('settings', withLocal({ ...lastSettings, ...shared }));
    },
    level: () => {}, beat: () => {}, glowState: () => {}, screensaverWake: () => {},
    saveLyrics: async () => false, // lyrics are edited on the PC
    saveRecording: async () => null, // reels are recorded on the PC
    window: (action) => {
      const d = document;
      if (action === 'fullscreen') {
        if (d.fullscreenElement) d.exitFullscreen().catch(() => {});
        else d.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
      }
      if (action === 'exit-fullscreen' && d.fullscreenElement) d.exitFullscreen().catch(() => {});
    }
  };
})();
