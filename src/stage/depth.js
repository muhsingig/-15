// Depth effect, like the iPhone lock screen: the people in the cover stand in front of the
// clock. MediaPipe's small selfie model (bundled, runs offline) finds them; its rough
// 256 px outline is then sharpened against the cover's own edges with a guided filter.
window.Depth = (() => {
  const BASE = new URL('../../node_modules/@mediapipe/selfie_segmentation/', location.href).href;
  let seg = null, busy = Promise.resolve();
  const cache = new Map(); // cover src -> mask data URL ('' = no people found)

  function model() {
    if (seg) return seg;
    seg = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = BASE + 'selfie_segmentation.js';
      s.onload = () => {
        const m = new window.SelfieSegmentation({ locateFile: (f) => BASE + f });
        m.setOptions({ modelSelection: 0 });
        resolve(m);
      };
      s.onerror = reject;
      document.head.appendChild(s);
    });
    return seg;
  }

  function runModel(m, img) {
    return new Promise((resolve, reject) => {
      m.onResults((r) => {
        const c = document.createElement('canvas');
        c.width = r.segmentationMask.width; c.height = r.segmentationMask.height;
        c.getContext('2d').drawImage(r.segmentationMask, 0, 0);
        resolve(c);
      });
      m.send({ image: img }).catch(reject);
    });
  }

  // box filter of radius r over a w x h Float32Array, using an integral image
  function box(src, w, h, r) {
    const ii = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) {
        row += src[y * w + x];
        ii[(y + 1) * (w + 1) + x + 1] = ii[y * (w + 1) + x + 1] + row;
      }
    }
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
        const sum = ii[y1 * (w + 1) + x1] - ii[y0 * (w + 1) + x1] - ii[y1 * (w + 1) + x0] + ii[y0 * (w + 1) + x0];
        out[y * w + x] = sum / ((y1 - y0) * (x1 - x0));
      }
    }
    return out;
  }

  // guided filter (He et al.): makes the soft model output follow the photo's real edges
  function guided(I, p, w, h, r, eps) {
    const n = w * h;
    const Ip = new Float32Array(n), II = new Float32Array(n);
    for (let i = 0; i < n; i++) { Ip[i] = I[i] * p[i]; II[i] = I[i] * I[i]; }
    const mI = box(I, w, h, r), mp = box(p, w, h, r), mIp = box(Ip, w, h, r), mII = box(II, w, h, r);
    const a = new Float32Array(n), b = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const cov = mIp[i] - mI[i] * mp[i], v = mII[i] - mI[i] * mI[i];
      a[i] = cov / (v + eps); b[i] = mp[i] - a[i] * mI[i];
    }
    const ma = box(a, w, h, r), mb = box(b, w, h, r);
    const q = new Float32Array(n);
    for (let i = 0; i < n; i++) q[i] = ma[i] * I[i] + mb[i];
    return q;
  }

  async function compute(src) {
    const img = new Image();
    img.src = src;
    await img.decode();
    const m = await model();
    const raw = await runModel(m, img);

    const S = 640, k = S / Math.max(img.width, img.height);
    const w = Math.round(img.width * k), h = Math.round(img.height * k);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const px = ctx.getImageData(0, 0, w, h).data;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(raw, 0, 0, w, h);
    const mk = ctx.getImageData(0, 0, w, h);
    const I = new Float32Array(w * h), p = new Float32Array(w * h);
    let people = 0;
    for (let i = 0; i < w * h; i++) {
      I[i] = (0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]) / 255;
      p[i] = mk.data[i * 4 + 3] / 255; // the model writes confidence into alpha
      if (p[i] > 0.6) people++;
    }
    if (people / (w * h) < 0.03) return ''; // no one in this picture
    const q = guided(I, p, w, h, 5, 0.0015);
    const ss = (x) => { const t = Math.min(1, Math.max(0, (x - 0.42) / 0.3)); return t * t * (3 - 2 * t); };
    for (let i = 0; i < w * h; i++) {
      mk.data[i * 4] = mk.data[i * 4 + 1] = mk.data[i * 4 + 2] = 255;
      mk.data[i * 4 + 3] = Math.round(ss(q[i]) * 255);
    }
    ctx.putImageData(mk, 0, 0);
    return c.toDataURL('image/png');
  }

  // Returns the mask for a cover (data URL), or '' when there's no one to cut out.
  function maskFor(src) {
    if (!src) return Promise.resolve('');
    if (cache.has(src)) return Promise.resolve(cache.get(src));
    const job = busy.then(() => compute(src)).catch((e) => { console.warn('[depth]', e && e.message); return ''; });
    busy = job.then(() => {});
    return job.then((mask) => { cache.set(src, mask); if (cache.size > 12) cache.delete(cache.keys().next().value); return mask; });
  }

  // How much of a screen rectangle the people cover (0..1), for a cover shown with
  // background-size: cover over a W x H view.
  async function coverage(mask, rect, W, H) {
    if (!mask) return 0;
    const img = new Image(); img.src = mask; await img.decode();
    const s = Math.max(W / img.width, H / img.height);
    const ox = (W - img.width * s) / 2, oy = (H - img.height * s) / 2;
    const c = document.createElement('canvas'); const n = 48; c.width = n; c.height = n;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, (rect.left - ox) / s, (rect.top - oy) / s, rect.width / s, rect.height / s, 0, 0, n, n);
    const d = ctx.getImageData(0, 0, n, n).data;
    let sum = 0;
    for (let i = 3; i < d.length; i += 4) sum += d[i];
    return sum / (255 * n * n);
  }

  return { maskFor, coverage };
})();
