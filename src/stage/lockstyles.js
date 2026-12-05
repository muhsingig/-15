// The other lock-screen lyric styles (the constellation lives in constellation.js):
//   pulse    one big word at a time, punching on the beat
//   karaoke  the current line, filling in word by word, with the next line below
//   vinyl    a spinning record made from the cover, with the line beside it
// All of them use the word timings from Constellation.lineAt().
window.LockStyles = (() => {
  let root, pulse, karaoke, kLine, kMean, kNext, vinyl, vLine, vMean;
  let style = 'constellation';
  let lineIdx = -2, wordIdx = -2;

  function init(el) {
    root = el;
    root.innerHTML = `
      <div id="ls-pulse"><span></span></div>
      <div id="ls-karaoke"><div class="k-line"></div><div class="k-mean"></div><div class="k-next"></div></div>
      <div id="ls-vinyl"><div class="disc"><div class="grooves"></div><div class="label"></div><div class="hole"></div></div>
        <div class="v-text"><div class="v-line"></div><div class="v-mean"></div></div></div>`;
    pulse = root.querySelector('#ls-pulse span');
    karaoke = root.querySelector('#ls-karaoke');
    kLine = karaoke.querySelector('.k-line'); kMean = karaoke.querySelector('.k-mean'); kNext = karaoke.querySelector('.k-next');
    vinyl = root.querySelector('#ls-vinyl');
    vLine = vinyl.querySelector('.v-line'); vMean = vinyl.querySelector('.v-mean');
  }

  function setStyle(s) {
    style = s;
    root.dataset.style = s;
    lineIdx = -2; wordIdx = -2;
  }

  function setArt(src) {
    if (!vinyl) return;
    vinyl.querySelector('.label').style.backgroundImage = src ? `url("${src}")` : 'none';
  }

  const lastOn = (line, t) => {
    let k = -1;
    if (line) line.words.forEach((w, i) => { if (Constellation.wordOn(w.at, t)) k = i; });
    return k;
  };

  function update(t, showMeaning) {
    if (!root || style === 'constellation') return;
    const { index, line, next } = Constellation.lineAt(t);
    const real = line && !line.gap ? line : null;
    const k = lastOn(real, t);

    if (style === 'pulse') {
      const text = real && k >= 0 ? real.words[k].text : '';
      if (index !== lineIdx || k !== wordIdx) {
        pulse.textContent = text;
        pulse.classList.remove('hit'); void pulse.offsetWidth; // restart the punch animation
        if (text) pulse.classList.add('hit');
      }
    }

    if (style === 'karaoke' || style === 'vinyl') {
      const lineEl = style === 'karaoke' ? kLine : vLine;
      const meanEl = style === 'karaoke' ? kMean : vMean;
      if (index !== lineIdx) {
        lineEl.classList.remove('in'); void lineEl.offsetWidth;
        lineEl.innerHTML = '';
        if (real) {
          real.words.forEach((w) => { const s = document.createElement('span'); s.textContent = w.text + ' '; lineEl.appendChild(s); });
          lineEl.classList.add('in');
        }
        meanEl.textContent = real && showMeaning ? real.meaning : '';
        if (style === 'karaoke') kNext.textContent = next && !next.gap ? next.text : '';
      }
      if (k !== wordIdx || index !== lineIdx) {
        [...lineEl.children].forEach((s, i) => s.classList.toggle('sung', i <= k));
      }
    }
    lineIdx = index; wordIdx = k;
  }

  function playing(on) { if (vinyl) vinyl.classList.toggle('spinning', on); }

  return { init, setStyle, setArt, update, playing, get style() { return style; } };
})();
