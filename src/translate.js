// English meaning for lyrics in other languages (Hindi, Punjabi, Spanish, K-pop...), shown
// under each line when "English meaning" is on. Uses Google Translate's free web endpoint,
// with MyMemory as a fallback. Only the song's lyric lines are sent; results are cached.
const fs = require('fs');
const path = require('path');

let cache = null, cacheFile = null;
function load(dir) {
  if (cache) return;
  cacheFile = path.join(dir, 'meaning-cache.json');
  try { cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch { cache = {}; }
}
function save() {
  // keep the cache from growing forever: newest 400 songs
  const keys = Object.keys(cache);
  if (keys.length > 400) for (const k of keys.slice(0, keys.length - 400)) delete cache[k];
  try { fs.writeFileSync(cacheFile, JSON.stringify(cache)); } catch {}
}

// Inside the app, Chromium's network stack (Google turns Node's plain requests away with 429).
const doFetch = (() => { try { const { net } = require('electron'); if (net && net.fetch) return net.fetch.bind(net); } catch {} return fetch; })();

async function getJson(url, ms = 9000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await doFetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'Mozilla/5.0 Afterglow' } });
    if (!res.ok) return null;
    return await res.json();
  } catch { return null; } finally { clearTimeout(t); }
}

// One request per chunk of lines (newlines survive the round trip).
async function google(lines) {
  const out = [];
  let lang = null;
  for (let i = 0; i < lines.length;) {
    const chunk = [];
    let len = 0;
    while (i < lines.length && len + lines[i].length < 1500) { chunk.push(lines[i]); len += lines[i].length + 1; i++; }
    if (!chunk.length) { chunk.push(lines[i].slice(0, 1500)); i++; }
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=${encodeURIComponent(chunk.join('\n'))}`;
    const j = await getJson(url);
    if (!j || !Array.isArray(j[0])) return null;
    lang = lang || j[2];
    const text = j[0].map((seg) => seg[0] || '').join('');
    const parts = text.split('\n');
    if (parts.length !== chunk.length) return null; // lines got merged; don't misalign meanings
    out.push(...parts.map((s) => s.trim()));
  }
  return { lang, lines: out };
}

async function myMemory(lines) {
  const out = [];
  for (const l of lines) {
    const j = await getJson(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(l.slice(0, 450))}&langpair=hi|en`);
    if (!j || !j.responseData) return null;
    out.push(String(j.responseData.translatedText || '').trim());
  }
  return { lang: 'hi', lines: out };
}

const same = (a, b) => a.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') === b.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// lines: [{t, text}] -> same lines with `meaning` added (or the input unchanged for English songs)
async function addMeanings(key, lines, dir) {
  load(dir);
  const texts = [...new Set(lines.map((l) => (l.text || '').trim()).filter(Boolean))];
  if (!texts.length) return lines;
  let got = cache[key];
  if (!got) {
    got = (await google(texts)) || (/[ऀ-ॿ]/.test(texts.join('')) ? await myMemory(texts) : null);
    if (!got) return lines; // offline or blocked: try again next time
    got = { lang: got.lang, map: Object.fromEntries(texts.map((t, i) => [t, got.lines[i] || ''])) };
    cache[key] = got;
    save();
  }
  if (got.lang === 'en') return lines;
  return lines.map((l) => {
    const m = got.map[(l.text || '').trim()];
    return m && !same(m, l.text) ? { ...l, meaning: m } : l;
  });
}

module.exports = { addMeanings };
