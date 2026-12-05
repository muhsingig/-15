// Lock-screen lyrics: each word of the current line lands somewhere on the cover with a
// small star, joined to the word before it by a thin line, like a constellation.
// LRC files only time whole lines, so words are spread across the line by length.
window.Constellation = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  let root = null;          // <g> that holds one group per line
  let lines = [];           // [{ t, words: [{ text, at }] } | { t, gap: true }]
  let current = -1;         // index into lines of the group on screen
  let group = null;         // { el, nodes: [{ el, at }] }
  let size = { w: 0, h: 0 };
  let lastBoxes = [];       // where the previous line's words were, so the next one avoids them
  let beatAt = -1e9;        // song time of the last kick drum, so words can land on the beat
  const SNAP = 260;         // a word may appear up to this early if a beat falls there

  // a word is visible once its estimated time arrives, or a little earlier on a beat
  const wordOn = (at, t) => at <= t || (t >= at - SNAP && beatAt >= at - SNAP);
  function lineIndexAt(t) {
    let idx = -1;
    for (let i = 0; i < lines.length; i++) { if (lines[i].t <= t) idx = i; else break; }
    return idx;
  }

  // small seeded random, so a line always lands in the same shape
  function rng(seedText) {
    let h = 2166136261;
    for (let i = 0; i < seedText.length; i++) { h ^= seedText.charCodeAt(i); h = Math.imul(h, 16777619); }
    return () => {
      h += 0x6d2b79f5;
      let t = h;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const tidy = (w) => w.replace(/^[^\p{L}\p{M}\p{N}'’]+|[^\p{L}\p{M}\p{N}'’]+$/gu, '');

  // display: the stage's list of { t, text } / { t, dots } lines; shown: script conversion
  function setLines(display, shown) {
    clear();
    lines = display.map((l, i) => {
      if (l.dots || l.t == null) return { t: l.t ?? 0, gap: true };
      const text = shown(l.text);
      const latin = /[A-Za-z]/.test(text);
      const next = display[i + 1]?.t ?? l.t + 6000;
      // lyrics with real word timings (enhanced LRC) are used as they are
      if (l.words && l.words.length) {
        // raw: the word as written (case, punctuation) for karaoke; text: tidied for the sky
        const timed = l.words.map((w) => ({ raw: shown(w.text).trim(), text: tidy(shown(w.text)), at: w.at })).filter((w) => w.text);
        if (timed.length) return { t: l.t, end: next, text, meaning: l.meaning || '', timed: true, words: timed.map((w) => ({ ...w, text: latin ? w.text.toLowerCase() : w.text })) };
      }
      const raws = text.split(/\s+/).filter((w) => tidy(w));
      const words = raws.map(tidy).map((w) => (latin ? w.toLowerCase() : w));
      const avail = Math.max(600, next - l.t);
      const speak = Math.min(avail * 0.9, Math.max(900, words.length * 480 + 300));
      const total = words.reduce((s, w) => s + w.length + 1.5, 0) || 1;
      let cum = 0;
      return {
        t: l.t,
        end: Math.min(next, l.t + speak + 700),
        text,
        meaning: l.meaning || '',
        words: words.map((w, j) => { const at = l.t + speak * (cum / total); cum += w.length + 1.5; return { text: w, raw: raws[j], at }; })
      };
    });
  }

  function clear() {
    current = -1;
    lastBoxes = [];
    if (group) retire(group);
    group = null;
  }

  function retire(g) {
    g.el.classList.add('gone');
    setTimeout(() => g.el.remove(), 1700);
  }

  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  // Places the words of one line: a random walk across the lower part of the screen,
  // keeping clear of the clock, the controls and the words already placed.
  function build(index) {
    const line = lines[index];
    const { w: W, h: H } = size;
    const fs = Math.max(18, Math.min(40, H * 0.031));
    const rand = rng(`${index}|${line.words.map((x) => x.text).join(' ')}`);
    // keep clear of the clock and the controls (left on wide screens, along the bottom on tall ones)
    const tall = H > W * 1.25;
    const box = tall ? { x0: W * 0.08, x1: W * 0.92, y0: H * 0.34, y1: H * 0.74 } : { x0: W * 0.16, x1: W * 0.94, y0: H * 0.38, y1: H * 0.88 };
    const placed = [];
    const g = el('g', { class: 'line-group' }, root);
    g.style.setProperty('--fs', `${fs}px`);
    const nodes = [];
    let prev = null;

    const widthOf = (text) => text.length * fs * 0.56 + fs * 0.9;
    const avoid = lastBoxes;
    const overlaps = (r) => placed.concat(avoid).reduce((n, p) =>
      n + Math.max(0, Math.min(r.x + r.w, p.x + p.w) - Math.max(r.x, p.x)) *
          Math.max(0, Math.min(r.y + r.h, p.y + p.h) - Math.max(r.y, p.y)), 0);

    line.words.forEach((word, i) => {
      const w = widthOf(word.text), h = fs * 1.7;
      let best = null, bestScore = Infinity;
      for (let k = 0; k < 28; k++) {
        let x, y;
        if (!prev) {
          x = box.x0 + (0.15 + rand() * 0.55) * (box.x1 - box.x0 - w);
          y = box.y0 + (0.1 + rand() * 0.6) * (box.y1 - box.y0);
        } else {
          const ang = rand() * Math.PI * 2;
          const dist = fs * (3.2 + rand() * 4.2);
          x = prev.x + Math.cos(ang) * dist * 1.5;
          y = prev.y + Math.sin(ang) * dist;
        }
        const r = { x: x - fs * 0.3, y: y - fs * 1.2, w, h };
        const outside = Math.max(0, box.x0 - r.x) + Math.max(0, r.x + r.w - box.x1) +
                        Math.max(0, box.y0 - r.y) + Math.max(0, r.y + r.h - box.y1);
        const score = overlaps(r) + outside * fs * 40;
        if (score < bestScore) { best = { x, y, r }; bestScore = score; }
        if (score === 0) break;
      }
      placed.push(best.r);
      const star = { x: best.x - fs * 0.15, y: best.y - fs * 1.05 };
      const node = el('g', { class: 'node' }, g);
      if (prev) el('line', { class: 'edge', x1: prev.star.x, y1: prev.star.y, x2: star.x, y2: star.y, pathLength: 1 }, node);
      const s = el('g', { transform: `translate(${star.x} ${star.y}) scale(${fs * (i === 0 ? 0.42 : 0.3)})` }, node);
      el('use', { href: '#star', class: 'star' }, s);
      const t = el('text', { x: best.x + fs * 0.25, y: best.y, class: 'word' }, node);
      t.textContent = word.text;
      // light patch of the cover under this word: give it a dark halo so it stays readable
      if (window.Contrast && Contrast.lum(best.r) > 0.38) node.classList.add('on-light');
      nodes.push({ el: node, at: word.at });
      prev = { x: best.x, y: best.y, star };
    });

    lastBoxes = placed;
    // a few loose stars around the shape, like the faint ones in a real constellation
    const spare = Math.min(3, nodes.length);
    for (let k = 0; k < spare; k++) {
      const host = nodes[Math.floor(rand() * nodes.length)];
      const line0 = host.el.querySelector('use').parentNode.getAttribute('transform').match(/translate\(([-\d.]+) ([-\d.]+)\)/);
      const hx = +line0[1], hy = +line0[2];
      const ang = rand() * Math.PI * 2, dist = fs * (2.5 + rand() * 3);
      const sx = Math.min(W * 0.97, Math.max(W * 0.12, hx + Math.cos(ang) * dist * 1.4));
      const sy = Math.min(H * 0.95, Math.max(H * 0.34, hy + Math.sin(ang) * dist));
      const n = el('g', { class: 'node faint' }, g);
      el('line', { class: 'edge', x1: hx, y1: hy, x2: sx, y2: sy, pathLength: 1 }, n);
      const s = el('g', { transform: `translate(${sx} ${sy}) scale(${fs * 0.18})` }, n);
      el('use', { href: '#star', class: 'star' }, s);
      nodes.push({ el: n, at: host.at + 250 });
    }
    return { el: g, nodes };
  }

  // t: song position (ms, offset applied); W/H: the view size
  function update(t, W, H) {
    if (!root) return;
    if (W !== size.w || H !== size.h) { size = { w: W, h: H }; if (group) { retire(group); group = null; current = -1; } }
    const idx = lineIndexAt(t);
    if (idx !== current) {
      if (group) retire(group);
      group = null;
      current = idx;
      if (idx >= 0 && !lines[idx].gap && lines[idx].words.length) group = build(idx);
    }
    if (!group) return;
    let newest = null;
    for (const n of group.nodes) {
      const on = wordOn(n.at, t);
      if (on && !n.el.classList.contains('on')) n.el.classList.add('on');
      if (on && !n.el.classList.contains('faint')) newest = n;
    }
    for (const n of group.nodes) n.el.classList.toggle('now', n === newest);
  }

  return {
    init(rootEl) { root = rootEl; },
    setLines,
    clear,
    update,
    beat(songT) { beatAt = songT; },
    wordOn,
    // for the other lock-screen styles: the line being sung and its timed words
    lineAt(t) { const i = lineIndexAt(t); return { index: i, line: lines[i] || null, next: lines[i + 1] || null }; },
    get count() { return lines.length; },
    get lines() { return lines; }
  };
})();
