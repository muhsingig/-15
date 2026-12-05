// Keeps lyrics readable on any cover. A tiny brightness map of the cover (as it is drawn
// full-screen) tells the other scripts how light the picture is under a word, the clock or
// a whole area, so they can add a dark halo or dim the picture just where it's needed.
window.Contrast = (() => {
  let img = null, src = '', grid = null, gw = 0, gh = 0, mean = 0.3;

  function build() {
    if (!img) { grid = null; return; }
    const W = innerWidth || 1280, H = innerHeight || 800;
    gw = 64; gh = Math.max(8, Math.round(64 * H / W));
    const c = document.createElement('canvas'); c.width = gw; c.height = gh;
    const x = c.getContext('2d', { willReadFrequently: true });
    const s = Math.max(gw / img.width, gh / img.height);
    x.drawImage(img, (gw - img.width * s) / 2, (gh - img.height * s) / 2, img.width * s, img.height * s);
    const d = x.getImageData(0, 0, gw, gh).data;
    grid = new Float32Array(gw * gh);
    let sum = 0;
    for (let i = 0; i < gw * gh; i++) {
      grid[i] = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) / 255;
      sum += grid[i];
    }
    mean = sum / (gw * gh);
  }

  async function setArt(next) {
    src = next || '';
    img = null; grid = null; mean = 0.3;
    if (!next) return;
    const i = new Image(); i.src = next;
    try { await i.decode(); } catch { return; }
    if (src !== next) return;
    img = i; build();
  }

  // average brightness (0..1) of a screen rectangle {x, y, w, h} in CSS pixels
  function lum(r) {
    if (!grid) return 0.3;
    const W = innerWidth || 1, H = innerHeight || 1;
    const x0 = Math.max(0, Math.floor(r.x / W * gw)), x1 = Math.min(gw - 1, Math.ceil((r.x + r.w) / W * gw));
    const y0 = Math.max(0, Math.floor(r.y / H * gh)), y1 = Math.min(gh - 1, Math.ceil((r.y + r.h) / H * gh));
    let sum = 0, n = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { sum += grid[y * gw + x]; n++; }
    return n ? sum / n : mean;
  }

  // brightness that only the lightest (1 - q) of the picture goes above, e.g. q = 0.8
  function high(q) {
    if (!grid) return 0.3;
    const a = Array.from(grid).sort((x, y) => x - y);
    return a[Math.min(a.length - 1, Math.floor(a.length * q))];
  }

  addEventListener('resize', () => { build(); });
  return { setArt, lum, high, mean: () => mean, ready: () => !!grid };
})();
