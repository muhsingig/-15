// Karaoke mode (K): two big lines like a karaoke machine. The line being sung fills with
// colour from left to right, word by word, in time with the song; the next line waits in
// the other row. Before a line that comes after a break, three dots count you in.
window.Karaoke = (() => {
  let root, rows, note, deps;
  const shownIn = [null, null]; // which line each row holds
  let lastKey = '';

  function init(el, d) {
    root = el; deps = d;
    rows = [...root.querySelectorAll('.kr-row')].map((r) => ({
      el: r, words: r.querySelector('.kr-words'), mean: r.querySelector('.kr-mean'), dots: r.querySelector('.kr-dots')
    }));
    note = root.querySelector('.kr-note');
  }

  function reset() {
    shownIn[0] = shownIn[1] = null;
    if (!rows) return;
    for (const r of rows) { r.words.innerHTML = ''; r.mean.textContent = ''; r.el.className = 'kr-row'; }
  }

  // the timed lines, without the gaps (instrumental breaks)
  function realLines() {
    return (Constellation.lines || []).map((l, i) => ({ ...l, index: i })).filter((l) => !l.gap && l.words && l.words.length);
  }

  function fill(row, line) {
    row.words.innerHTML = '';
    for (const w of line.words) {
      const s = document.createElement('span');
      s.className = 'kw';
      s.textContent = w.raw || w.text;
      row.words.appendChild(s);
      row.words.appendChild(document.createTextNode(' '));
    }
    row.mean.textContent = deps.meaning() && line.meaning ? line.meaning : '';
    row.el.classList.remove('in'); void row.el.offsetWidth; row.el.classList.add('in');
  }

  function update(t, state) {
    if (!root) return;
    if (state !== 'synced') {
      reset();
      note.textContent = {
        plain: 'These lyrics have no timing yet. Press Ctrl+E to tap along and sync them',
        missing: 'No lyrics for this song. Press Ctrl+E to add them',
        loading: 'Finding lyrics…',
        instrumental: '♪ Instrumental'
      }[state] || '';
      return;
    }
    note.textContent = '';
    const all = realLines();
    if (!all.length) { reset(); return; }
    const key = `${all.length}|${all[0].t}|${all[0].text}|${deps.meaning()}`;
    if (key !== lastKey) { lastKey = key; reset(); }

    // the line being sung (if any), else the next one to come
    let k = -1;
    for (let i = 0; i < all.length; i++) if (all[i].t <= t) k = i; else break;
    const singing = k >= 0 && t < (all[k + 1] ? Math.min(all[k + 1].t, all[k].end + 1500) : all[k].end + 1500) ? k : -1;
    const first = singing >= 0 ? singing : k + 1;
    if (first >= all.length) { reset(); return; }
    const want = [all[first], all[first + 1] || null];

    // each line keeps its row (odd lines top, even lines bottom), like a karaoke machine
    for (const line of want) {
      if (!line) continue;
      const r = (all.indexOf(line)) % 2;
      if (shownIn[r] !== line.index) { shownIn[r] = line.index; fill(rows[r], line); }
    }
    for (let r = 0; r < 2; r++) {
      const line = want.find((l) => l && all.indexOf(l) % 2 === r);
      if (!line) { if (shownIn[r] !== null) { shownIn[r] = null; rows[r].words.innerHTML = ''; rows[r].mean.textContent = ''; } continue; }
      const live = all.indexOf(line) === singing;
      rows[r].el.classList.toggle('live', live);
      rows[r].el.classList.toggle('waiting', !live);
      // count-in dots before a line that follows a break (or the first line)
      const prev = all[all.indexOf(line) - 1];
      const breakBefore = !prev || line.t - prev.end > 3500;
      const left = line.t - t;
      const count = !live && breakBefore && left > 0 && left <= 3200 && all.indexOf(line) === first ? Math.ceil(left / 1000) : 0;
      rows[r].dots.dataset.n = String(Math.min(3, count));
      // the colour sweep: each word fills over the time until the next word starts
      const spans = rows[r].words.querySelectorAll('.kw');
      line.words.forEach((w, i) => {
        const end = line.words[i + 1] ? line.words[i + 1].at : Math.max(w.at + 350, Math.min(line.end, w.at + 1400));
        const p = live ? Math.max(0, Math.min(1, (t - w.at) / Math.max(120, end - w.at))) : 0;
        const s = spans[i];
        if (s && s.__p !== p) { s.__p = p; s.style.setProperty('--p', `${(p * 100).toFixed(1)}%`); }
      });
    }
  }

  return { init, update, reset };
})();
