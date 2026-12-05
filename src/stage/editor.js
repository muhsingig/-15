// Lyrics editor (Ctrl+E): paste lyrics for a song LRCLIB doesn't have, or that are wrong,
// then sync them by tapping Space as each line starts while the song plays.
// Saved lyrics are kept on this PC and always win over the downloaded ones.
window.LyricsEditor = (() => {
  let deps, root, area, syncBox, title, count, prevEl, curEl, nextEl, timeEl;
  let open = false, mode = 'paste', lines = [], stamps = [];
  const REACTION_MS = 140; // people tap a touch late

  const fmt = (ms) => {
    const s = Math.max(0, ms) / 1000;
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(2).padStart(5, '0')}`;
  };
  const stripTimes = (l) => l.replace(/\[[^\]]*\]/g, '').trim();

  function init(d) {
    deps = d;
    root = document.createElement('div');
    root.id = 'editor';
    root.innerHTML = `
      <div class="ed-card" role="dialog" aria-label="Edit lyrics">
        <div class="ed-head"><div class="ed-title"></div><button class="ed-x" data-ed="close" aria-label="Close">✕</button></div>
        <div class="ed-paste">
          <textarea spellcheck="false" placeholder="Paste the lyrics here, one line per line.&#10;Lines that already have times like [01:23.45] are used as they are."></textarea>
          <div class="ed-row">
            <button data-ed="reset" class="ghost">Use downloaded lyrics</button>
            <span class="grow"></span>
            <button data-ed="save-plain" class="ghost">Save without syncing</button>
            <button data-ed="start" class="main">Sync by tapping →</button>
          </div>
        </div>
        <div class="ed-sync">
          <p class="ed-help">Play the song. Press <kbd>Space</kbd> (or the big button) the moment each line starts.
            <kbd>Backspace</kbd> undoes, <kbd>←</kbd><kbd>→</kbd> jump 10 s.</p>
          <div class="ed-lines"><div class="ed-prev"></div><div class="ed-cur"></div><div class="ed-next"></div></div>
          <div class="ed-row">
            <button data-ed="back" class="ghost">← Edit text</button>
            <button data-ed="toggle" class="ghost">Play / pause</button>
            <span class="grow ed-time"></span><span class="ed-count"></span>
            <button data-ed="undo" class="ghost">Undo</button>
            <button data-ed="tap" class="main tap">Tap</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(root);
    area = root.querySelector('textarea');
    syncBox = root.querySelector('.ed-sync');
    title = root.querySelector('.ed-title');
    count = root.querySelector('.ed-count');
    prevEl = root.querySelector('.ed-prev'); curEl = root.querySelector('.ed-cur'); nextEl = root.querySelector('.ed-next');
    timeEl = root.querySelector('.ed-time');
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ed]');
      if (b) act(b.dataset.ed);
      else if (e.target === root) close();
    });
    document.addEventListener('keydown', onKey, true);
    setInterval(() => { if (open && mode === 'sync') timeEl.textContent = fmt(deps.positionNow()).slice(0, 5); }, 250);
  }

  function onKey(e) {
    if (!open) return;
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); if (mode === 'sync') setMode('paste'); else close(); return; }
    if (mode !== 'sync') return;
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) act('tap'); }
    if (e.key === 'Backspace') { e.preventDefault(); act('undo'); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); deps.media('back10'); }
    if (e.key === 'ArrowRight') { e.preventDefault(); deps.media('fwd10'); }
  }

  function render() {
    const i = stamps.length;
    prevEl.textContent = i > 0 ? lines[i - 1] : '';
    curEl.textContent = i < lines.length ? lines[i] : 'All lines synced';
    nextEl.textContent = lines.slice(i + 1, i + 3).join('\n');
    count.textContent = `${i} / ${lines.length}`;
  }

  function setMode(m) {
    mode = m;
    root.classList.toggle('syncing', m === 'sync');
    if (m === 'paste') setTimeout(() => area.focus(), 30);
  }

  async function save(text, msg) {
    const ok = await deps.save(text);
    deps.toast(ok ? msg : 'Could not save: the song changed');
    close();
  }

  function lrc() {
    return lines.map((l, i) => `[${fmt(stamps[i])}] ${l}`).join('\n');
  }

  function act(a) {
    if (a === 'close') return close();
    if (a === 'reset') return save('', 'Back to the downloaded lyrics');
    if (a === 'save-plain') {
      const text = area.value.trim();
      if (!text) return deps.toast('Paste some lyrics first');
      return save(text, 'Lyrics saved');
    }
    if (a === 'start') {
      lines = area.value.split(/\r?\n/).map(stripTimes).filter(Boolean);
      if (!lines.length) return deps.toast('Paste some lyrics first');
      stamps = [];
      setMode('sync'); render();
      return;
    }
    if (a === 'back') return setMode('paste');
    if (a === 'toggle') return deps.media('toggle');
    if (a === 'undo') { stamps.pop(); render(); return; }
    if (a === 'tap') {
      if (stamps.length >= lines.length) return;
      const t = Math.max(0, deps.positionNow() - REACTION_MS);
      stamps.push(Math.max(t, stamps.length ? stamps[stamps.length - 1] + 50 : 0));
      curEl.classList.remove('hit'); void curEl.offsetWidth; curEl.classList.add('hit');
      render();
      if (stamps.length === lines.length) save(lrc(), 'Synced lyrics saved');
    }
  }

  function openEditor(lyr, np) {
    if (!deps) return;
    open = true;
    title.textContent = `Lyrics for ${np.title || 'this song'}${np.artist ? ` · ${np.artist}` : ''}`;
    const have = (lyr && lyr.lines) || [];
    area.value = lyr && lyr.state === 'synced'
      ? have.filter((l) => l.text).map((l) => `[${fmt(l.t)}] ${l.text}`).join('\n')
      : have.map((l) => l.text).join('\n').trim();
    root.classList.add('open');
    setMode('paste');
  }
  function close() { open = false; root.classList.remove('open', 'syncing'); }

  return { init, open: openEditor, close, isOpen: () => open };
})();
