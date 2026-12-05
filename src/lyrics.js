// Synced lyrics from LRCLIB (https://lrclib.net) — free, no account or key.
// Results are cached on disk so a song is only looked up once.
const fs = require('fs');
const path = require('path');

const API = 'https://lrclib.net/api';
const HEADERS = { 'User-Agent': 'Afterglow/0.1.0 (desktop lyrics display)' };

let cache = null;
let cacheFile = null;

function loadCache(dir) {
  if (cache) return;
  cacheFile = path.join(dir, 'lyrics-cache.json');
  try { cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch { cache = {}; }
}
function saveCache() {
  try { fs.writeFileSync(cacheFile, JSON.stringify(cache)); } catch {}
}

// Lyrics you typed or synced yourself (Ctrl+E on the lyrics screen) win over LRCLIB.
let user = null, userFile = null;
function loadUser(dir) {
  if (user) return;
  userFile = path.join(dir, 'user-lyrics.json');
  try { user = JSON.parse(fs.readFileSync(userFile, 'utf8')); } catch { user = {}; }
}
const keyFor = (track) => { const w = guessTrack(track); return `${w.artist}|${w.title}`.toLowerCase(); };
function setUser(track, lrc, dir) {
  loadUser(dir);
  const k = keyFor(track);
  if (lrc && lrc.trim()) user[k] = lrc; else delete user[k];
  try { fs.writeFileSync(userFile, JSON.stringify(user, null, 1)); } catch {}
}

// Strip the junk players and YouTube put in titles so the lookup matches.
function cleanTitle(t = '') {
  return t
    .replace(/\s*[\(\[][^\)\]]*(official|video|audio|lyrics?|visuali[sz]er|music video|hd|4k|remaster|explicit|clean)[^\)\]]*[\)\]]/gi, '')
    .replace(/\s*-\s*(\d{4}\s*)?remaster(ed)?(\s*\d{4})?.*$/i, '')
    .replace(/\s*-\s*(single|radio) (version|edit).*$/i, '')
    .replace(/\s*[\(\[]\s*(feat|ft|with)\.?\s[^\)\]]*[\)\]]/gi, '')
    .replace(/\s+(feat|ft)\.?\s.+$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
function cleanArtist(a = '') {
  return a
    .replace(/\s*-\s*Topic$/i, '')           // YouTube auto channels
    .replace(/VEVO$/i, '')
    .split(/\s*(,|&|\sx\s|feat\.?|ft\.?)\s*/i)[0]
    .trim();
}

// Browsers report YouTube videos as title "Artist - Song", artist = channel name.
function guessTrack({ title = '', artist = '', album = '', durationMs = 0 }) {
  let t = title, a = artist;
  const m = title.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (m && (!artist || /vevo|topic|records|music|official/i.test(artist) || !album)) {
    a = m[1]; t = m[2];
  }
  return { title: cleanTitle(t), artist: cleanArtist(a), album, duration: Math.round(durationMs / 1000) };
}

async function getJson(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(url, { headers: HEADERS, signal: ctrl.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch { return null; } finally { clearTimeout(timer); }
}

function pickBest(list, want) {
  if (!Array.isArray(list) || !list.length) return null;
  const scored = list.map((r) => {
    let s = 0;
    if (r.syncedLyrics) s += 10;
    if (r.plainLyrics) s += 2;
    if (want.duration && r.duration) s -= Math.min(10, Math.abs(r.duration - want.duration));
    if (r.trackName?.toLowerCase() === want.title.toLowerCase()) s += 4;
    if (r.artistName?.toLowerCase().includes(want.artist.toLowerCase())) s += 3;
    return { r, s };
  }).sort((a, b) => b.s - a.s);
  return scored[0].r;
}

// "[01:23.45] line" -> [{ t: 83450, text: "line" }]
function parseLrc(lrc) {
  const lines = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!stamps.length) continue;
    const body = raw.replace(/\[[^\]]*\]/g, '');
    // "enhanced" LRC times each word too: <01:23.45>word <01:23.90>next
    const ms = (m, s) => Math.round((parseInt(m, 10) * 60 + parseFloat(s)) * 1000);
    let words = null;
    if (/<\d+:\d+(?:\.\d+)?>/.test(body)) {
      words = [];
      const re = /<(\d+):(\d+(?:\.\d+)?)>([^<]*)/g;
      let m;
      while ((m = re.exec(body))) {
        for (const w of m[3].trim().split(/\s+/).filter(Boolean)) words.push({ text: w, at: ms(m[1], m[2]) });
      }
      if (!words.length) words = null;
    }
    const text = body.replace(/<[^>]*>/g, '').replace(/\s{2,}/g, ' ').trim();
    for (const s of stamps) {
      const line = { t: ms(s[1], s[2]), text };
      if (words && stamps.length === 1) line.words = words;
      lines.push(line);
    }
  }
  return lines.sort((a, b) => a.t - b.t);
}

function shape(rec) {
  if (!rec) return { state: 'missing' };
  if (rec.instrumental) return { state: 'instrumental' };
  if (rec.syncedLyrics) return { state: 'synced', lines: parseLrc(rec.syncedLyrics) };
  if (rec.plainLyrics) {
    return { state: 'plain', lines: rec.plainLyrics.split(/\r?\n/).map((text) => ({ t: null, text: text.trim() })) };
  }
  return { state: 'missing' };
}

async function find(track, cacheDir) {
  loadCache(cacheDir);
  const want = guessTrack(track);
  if (!want.title) return { state: 'missing' };
  const cacheKey = `${want.artist}|${want.title}`.toLowerCase();
  loadUser(cacheDir);
  if (user[cacheKey]) {
    const lrc = user[cacheKey];
    const synced = /\[\d+:\d+(?:\.\d+)?\]/.test(lrc);
    return { ...shape(synced ? { syncedLyrics: lrc } : { plainLyrics: lrc }), mine: true };
  }
  if (cache[cacheKey]) return shape(cache[cacheKey]);

  const q = (o) => new URLSearchParams(Object.fromEntries(Object.entries(o).filter(([, v]) => v))).toString();
  let rec = null;

  // 1. exact match (fast, uses LRCLIB's own matching)
  if (want.artist) {
    rec = await getJson(`${API}/get?${q({
      artist_name: want.artist, track_name: want.title, album_name: want.album, duration: want.duration || ''
    })}`);
    if (rec && !rec.syncedLyrics && !rec.plainLyrics && !rec.instrumental) rec = null;
  }
  // 2. search by artist + track
  if (!rec?.syncedLyrics) {
    const list = await getJson(`${API}/search?${q({ track_name: want.title, artist_name: want.artist })}`);
    rec = pickBest(list, want) || rec;
  }
  // 3. free-text search as a last resort
  if (!rec) {
    const list = await getJson(`${API}/search?${q({ q: `${want.artist} ${want.title}`.trim() })}`);
    rec = pickBest(list, want);
  }

  if (rec) {
    cache[cacheKey] = {
      syncedLyrics: rec.syncedLyrics || null,
      plainLyrics: rec.plainLyrics || null,
      instrumental: !!rec.instrumental
    };
    saveCache();
  }
  return shape(rec);
}

module.exports = { find, guessTrack, parseLrc, cleanTitle, setUser };
