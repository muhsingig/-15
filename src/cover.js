// Real album covers, looked up when the player gives Windows no cover, a tiny one, a wide
// video thumbnail or a browser logo. First Apple's free iTunes Search API, then
// MusicBrainz + the Cover Art Archive (both free, no account or key), which has many songs
// Apple doesn't. Only the song's artist and title are sent. Results are cached on disk.
const fs = require('fs');
const path = require('path');
const { guessTrack, cleanTitle } = require('./lyrics');

const SIZE = 600; // px; big enough for full screen, small enough to pass between windows
const UA = 'Afterglow/0.2 (desktop lyrics display)';
const RETRY_MISS_MS = 3 * 24 * 3600 * 1000; // try songs with no cover again after 3 days

let cache = null;
let cacheFile = null;
function loadCache(dir) {
  if (cache) return;
  cacheFile = path.join(dir, 'cover-cache.json');
  try { cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch { cache = {}; }
}
function saveCache() {
  try { fs.writeFileSync(cacheFile, JSON.stringify(cache)); } catch {}
}

const norm = (s = '') => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');

async function fetchWithTimeout(url, ms = 8000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try { return await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': UA } }); }
  finally { clearTimeout(t); }
}

async function search(term, country) {
  const url = `https://itunes.apple.com/search?${new URLSearchParams({
    term, entity: 'song', limit: '15', country
  })}`;
  try {
    const res = await fetchWithTimeout(url);
    if (!res.ok) return [];
    return (await res.json()).results || [];
  } catch { return []; }
}

// Only accept a confident match: a wrong cover is worse than none.
function pick(results, want) {
  const wt = norm(want.title), wa = norm(want.artist), wal = norm(want.album);
  let best = null, bestScore = 0;
  for (const r of results) {
    if (!r.artworkUrl100) continue;
    const rt = norm(cleanTitle(r.trackName)), ra = norm(r.artistName);
    const titleOk = rt === wt || (wt.length > 3 && (rt.startsWith(wt) || wt.startsWith(rt)));
    const artistOk = wa && (ra.includes(wa) || wa.includes(ra));
    if (!titleOk) continue;
    if (wa && !artistOk) continue;
    let score = (rt === wt ? 4 : 2) + (artistOk ? 4 : 0);
    if (wal && norm(r.collectionName) === wal) score += 3;
    if (want.duration && r.trackTimeMillis) score -= Math.min(3, Math.abs(r.trackTimeMillis / 1000 - want.duration) / 10);
    if (/karaoke|tribute|cover version|lullaby/i.test(`${r.collectionName} ${r.artistName}`)) score -= 5;
    if (score > bestScore) { best = r; bestScore = score; }
  }
  // No artist known (e.g. a YouTube upload titled just "Song Name"): need an exact title.
  if (best && !wa && norm(cleanTitle(best.trackName)) !== wt) return null;
  return best;
}

// MusicBrainz knows the song's releases; the Cover Art Archive has their covers.
async function musicBrainz(want) {
  if (!want.artist) return null; // too risky without an artist
  const q = (v) => `"${v.replace(/["\\]/g, ' ')}"`;
  const url = `https://musicbrainz.org/ws/2/recording/?${new URLSearchParams({
    query: `recording:${q(want.title)} AND artist:${q(want.artist)}`, fmt: 'json', limit: '10'
  })}`;
  let recs;
  for (let attempt = 0; attempt < 2 && !recs; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1500)); // it allows ~1 request a second
    try {
      const res = await fetchWithTimeout(url);
      if (res.ok) recs = (await res.json()).recordings || [];
    } catch {}
  }
  if (!recs) return undefined; // service busy or offline: don't remember this as "no cover"
  const wt = norm(want.title), wa = norm(want.artist);
  const releases = [];
  for (const r of recs) {
    const rt = norm(cleanTitle(r.title));
    const ra = norm((r['artist-credit'] || []).map((c) => c.name + (c.joinphrase || '')).join(''));
    if (rt !== wt || !(ra.includes(wa) || wa.includes(ra))) continue;
    for (const rel of r.releases || []) if (!releases.includes(rel.id)) releases.push(rel.id);
  }
  for (const id of releases.slice(0, 4)) {
    const art = `https://coverartarchive.org/release/${id}/front-500`;
    try {
      const res = await fetchWithTimeout(art);
      if (res.ok && /^image\//.test(res.headers.get('content-type') || '')) return art;
    } catch {}
  }
  return null;
}

async function toDataUrl(url) {
  try {
    const res = await fetchWithTimeout(url);
    if (!res.ok) return null;
    const type = res.headers.get('content-type') || 'image/jpeg';
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:${type};base64,${buf.toString('base64')}`;
  } catch { return null; }
}

async function find(track, cacheDir, country = 'US') {
  loadCache(cacheDir);
  const want = guessTrack(track);
  if (!want.title) return null;
  const key = `${want.artist}|${want.title}`.toLowerCase();

  let art = cache[key];
  const staleMiss = !art || (typeof art === 'object' && Date.now() - art.miss > RETRY_MISS_MS);
  if (typeof art !== 'string' && (art === undefined || art === null || staleMiss)) {
    const term = `${want.artist} ${want.title}`.trim();
    let hit = pick(await search(term, country), want);
    if (!hit && country !== 'US') hit = pick(await search(term, 'US'), want);
    art = hit ? hit.artworkUrl100.replace(/\/\d+x\d+bb\./, `/${SIZE}x${SIZE}bb.`) : await musicBrainz(want);
    // remember misses too, so we don't ask every play (but try again in a few days)
    if (art !== undefined) { cache[key] = art || { miss: Date.now() }; saveCache(); }
  }
  if (typeof art !== 'string') return null;

  // Keep the image itself too, so a song you've played before shows its cover instantly.
  const file = path.join(cacheDir, 'covers', `${require('crypto').createHash('sha1').update(art).digest('hex')}.jpg`);
  try { return `data:image/jpeg;base64,${fs.readFileSync(file).toString('base64')}`; } catch {}
  const dataUrl = await toDataUrl(art);
  if (dataUrl) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
    } catch {}
  }
  return dataUrl;
}

module.exports = { find, pick };
