// Pulls 3 vivid colours out of the album art for the glow and backgrounds.
(function () {
  const FALLBACK = [[255, 92, 138], [255, 160, 90], [140, 110, 255]];

  function rgbToHsl([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0; const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h /= 6;
    }
    return [h, s, l];
  }
  function hslToRgb([h, s, l]) {
    if (s === 0) return [l * 255, l * 255, l * 255].map(Math.round);
    const hue = (p, q, t) => {
      if (t < 0) t += 1; if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    return [hue(p, q, h + 1 / 3), hue(p, q, h), hue(p, q, h - 1 / 3)].map((v) => Math.round(v * 255));
  }
  // Make a colour glow-worthy: saturated and bright, but never white.
  function lightUp(rgb) {
    const [h, s, l] = rgbToHsl(rgb);
    return hslToRgb([h, Math.min(1, Math.max(s, 0.55) * 1.15), Math.min(0.68, Math.max(l, 0.55))]);
  }
  function hueDist(a, b) { const d = Math.abs(a - b); return Math.min(d, 1 - d); }

  function fromImage(img) {
    const N = 48;
    const c = document.createElement('canvas'); c.width = c.height = N;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, N, N);
    const px = ctx.getImageData(0, 0, N, N).data;
    const buckets = new Map();
    let sum = [0, 0, 0], n = 0;
    for (let i = 0; i < px.length; i += 4) {
      const rgb = [px[i], px[i + 1], px[i + 2]];
      sum[0] += rgb[0]; sum[1] += rgb[1]; sum[2] += rgb[2]; n++;
      const [h, s, l] = rgbToHsl(rgb);
      if (l < 0.08 || l > 0.95) continue;
      const key = `${Math.round(h * 18)}`;
      const weight = 0.25 + s * s * 2 + (l > 0.2 && l < 0.8 ? 0.4 : 0);
      const b = buckets.get(key) || { w: 0, r: 0, g: 0, b: 0, s: 0 };
      b.w += weight; b.r += rgb[0] * weight; b.g += rgb[1] * weight; b.b += rgb[2] * weight; b.s += s * weight;
      buckets.set(key, b);
    }
    const avg = sum.map((v) => Math.round(v / n));
    const ranked = [...buckets.values()]
      .map((b) => ({ rgb: [b.r / b.w, b.g / b.w, b.b / b.w].map(Math.round), w: b.w, sat: b.s / b.w }))
      .sort((a, b) => b.w - a.w);
    const picked = [];
    for (const cand of ranked) {
      const h = rgbToHsl(cand.rgb)[0];
      if (picked.every((p) => hueDist(rgbToHsl(p)[0], h) > 0.06)) picked.push(cand.rgb);
      if (picked.length === 3) break;
    }
    // Greyscale covers: tint a single warm hue instead of glowing grey.
    const colourful = ranked.length && ranked[0].sat > 0.12;
    let colors = picked.map(lightUp);
    if (!colourful || !colors.length) {
      const base = colors[0] ? rgbToHsl(colors[0])[0] : 0.95;
      colors = [hslToRgb([base, 0.7, 0.62]), hslToRgb([(base + 0.06) % 1, 0.65, 0.58]), hslToRgb([(base + 0.94) % 1, 0.6, 0.6])];
    }
    while (colors.length < 3) {
      const [h, s, l] = rgbToHsl(colors[colors.length - 1]);
      colors.push(hslToRgb([(h + 0.08) % 1, s, l]));
    }
    return { colors, average: avg };
  }

  window.Palette = {
    FALLBACK,
    from(dataUrl) {
      return new Promise((resolve) => {
        if (!dataUrl) return resolve({ colors: FALLBACK, average: [20, 16, 24] });
        const img = new Image();
        img.onload = () => { try { resolve(fromImage(img)); } catch { resolve({ colors: FALLBACK, average: [20, 16, 24] }); } };
        img.onerror = () => resolve({ colors: FALLBACK, average: [20, 16, 24] });
        img.src = dataUrl;
      });
    },
    toHsl: rgbToHsl,
    fromHsl: hslToRgb,
    css: (rgb, a = 1) => `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a})`
  };
})();
