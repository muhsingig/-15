// Hindi (Devanagari) -> everyday Hinglish spelling, e.g. "तो फिर आओ, मुझको सताओ" -> "to phir aao, mujhko satao".
// Rule-based: it drops the silent "a" the way Hindi is spoken (dil, not dila; mujhko, not mujhako)
// and uses the spellings people type (aa, ee, oo, sh, ch). It won't match every lyric site exactly.
(function (root) {
  const CONS = {
    'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n',
    'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
    'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
    'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
    'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
    'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'ळ': 'l',
    'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
    // nukta letters, both precomposed and as base + ़
    'क़': 'q', 'ख़': 'kh', 'ग़': 'gh', 'ज़': 'z', 'ड़': 'd', 'ढ़': 'dh', 'फ़': 'f', 'य़': 'y'
  };
  const NUKTA = { 'क': 'क़', 'ख': 'ख़', 'ग': 'ग़', 'ज': 'ज़', 'ड': 'ड़', 'ढ': 'ढ़', 'फ': 'फ़', 'य': 'य़' };
  const VOWELS = { 'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऑ': 'o', 'ऍ': 'e' };
  const MATRAS = { 'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e' };
  const VIRAMA = '्', ANUSVARA = 'ं', CHANDRA = 'ँ', VISARGA = 'ः', NUKTA_SIGN = '़';
  const LABIAL = /^(p|ph|b|bh|m)$/;
  const isDeva = (ch) => ch >= 'ऀ' && ch <= 'ॿ';

  // Split one Devanagari word into units: { c: consonant sound or '', v: vowel sound, kind, nasal }
  // kind: 'schwa' (inherent a), 'matra', 'indep' (vowel letter), 'none' (virama, part of a cluster)
  function parse(word) {
    const units = [];
    const chars = [...word.normalize('NFC')];
    for (let i = 0; i < chars.length; i++) {
      let ch = chars[i];
      if (chars[i + 1] === NUKTA_SIGN && NUKTA[ch]) { ch = NUKTA[ch]; i++; }
      if (CONS[ch] !== undefined) {
        units.push({ c: CONS[ch], v: 'a', kind: 'schwa', nasal: false, letter: ch });
      } else if (VOWELS[ch] !== undefined) {
        units.push({ c: '', v: VOWELS[ch], kind: 'indep', nasal: false, letter: ch });
      } else if (MATRAS[ch] !== undefined && units.length) {
        const u = units[units.length - 1]; u.v = MATRAS[ch]; u.kind = 'matra';
      } else if (ch === VIRAMA && units.length) {
        const u = units[units.length - 1]; u.v = ''; u.kind = 'none';
      } else if ((ch === ANUSVARA || ch === CHANDRA) && units.length) {
        units[units.length - 1].nasal = true;
      } else if (ch === VISARGA && units.length) {
        units[units.length - 1].v += 'h';
      } else if (ch === NUKTA_SIGN) {
        // stray nukta: ignore
      } else {
        units.push({ raw: ch });
      }
    }
    return units;
  }

  // Everyday words whose usual Hinglish spelling the rules can't guess.
  const COMMON = {
    'हम': 'hum', 'कहना': 'kehna', 'कहा': 'kaha', 'कहते': 'kehte', 'रहना': 'rehna', 'रहा': 'raha',
    'रहे': 'rahe', 'पहला': 'pehla', 'पहली': 'pehli', 'सहना': 'sehna', 'यह': 'yeh', 'वह': 'woh',
    'दीवाना': 'deewana', 'दीवानी': 'deewani', 'नहीं': 'nahi', 'यहाँ': 'yahan', 'वहाँ': 'wahan',
    'कहाँ': 'kahan', 'जहाँ': 'jahan', 'मुझे': 'mujhe', 'तुझे': 'tujhe', 'हमें': 'humein', 'तुम्हें': 'tumhe'
  };

  function wordToLatin(word) {
    if (COMMON[word.normalize('NFC')]) return COMMON[word.normalize('NFC')];
    const u = parse(word);
    const n = u.length;
    const hasVowel = (x) => x && !x.raw && x.v !== '' && !x.dropped;
    // 1. silent final "a" (but keep it for one-letter words like न = "na")
    const last = n - 1;
    if (n > 1 && u[last].kind === 'schwa' && !u[last].nasal) u[last].dropped = true;
    // 2. silent middle "a": vowel + C(a) + C+vowel -> drop, scanning right to left
    for (let i = n - 2; i >= 1; i--) {
      const x = u[i];
      if (x.kind !== 'schwa' || x.nasal || x.raw) continue;
      if (!hasVowel(u[i - 1]) || u[i - 1].nasal) continue; // zindagi, not zindgi
      const next = u[i + 1];
      if (!next || next.raw || next.c === '' || !hasVowel(next)) continue;
      if (u[i - 1].kind === 'none') continue;
      x.dropped = true;
    }
    // 3. spell it
    let out = '';
    for (let i = 0; i < n; i++) {
      const x = u[i];
      if (x.raw) { out += x.raw === '।' || x.raw === '॥' ? '.' : x.raw; continue; }
      let c = x.c;
      if (x.letter === 'व') c = i === 0 ? 'v' : 'w';                  // vo, hawa, deewana
      if (x.letter === 'ज' && u[i + 1] && u[i + 1].letter === 'ञ') c = 'g'; // ज्ञ = gy(aan)
      if (x.letter === 'ञ' && u[i - 1] && u[i - 1].letter === 'ज') c = 'y';
      let v = x.dropped ? '' : x.v;
      const atEnd = i === n - 1;
      const nextIsVowel = u[i + 1] && !u[i + 1].raw && u[i + 1].c === '';
      if (v === 'aa' && x.kind === 'matra' && (atEnd || nextIsVowel)) v = 'a';   // mera, satao
      if (v === 'ee' && atEnd) v = 'i';                                          // thi, zindagi
      if (v === 'oo' && atEnd && x.kind === 'matra') v = 'u';                    // tu
      // a glide between vowels: gaye, aayi
      if (x.c === '' && i > 0 && hasVowel(u[i - 1]) && /^(e|ee|i|ai)$/.test(x.v)) c = 'y';
      let nasal = '';
      if (x.nasal) {
        const nx = u[i + 1];
        nasal = nx && !nx.raw && LABIAL.test(nx.c) ? 'm' : 'n';
        if (!v && !x.dropped) v = 'a';
        if (x.dropped) v = 'a';
      }
      out += c + v + nasal;
    }
    return out;
  }

  function toLatin(text) {
    if (!text || ![...text].some(isDeva)) return text;
    const out = text
      .replace(/[ऀ-ॣ०-ॿ]+/g, (w) => wordToLatin(w)) // words (dandas excluded)
      .replace(/।|॥/g, '.');                                     // । ॥ -> full stop
    // capitalise the first letter of the line, like most lyric sites
    return out.replace(/^(\s*["'(¿¡]?)([a-z])/, (_, p, ch) => p + ch.toUpperCase());
  }

  const api = { toLatin, hasDevanagari: (t) => !!t && [...t].some(isDeva) };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Translit = api;
})(typeof window !== 'undefined' ? window : globalThis);
