// ─────────────────────────────────────────────────────────────────────────────
//  memory.js — translation memory and terminology built from the game itself.
//
//  • exact memory: an English text that also exists in vanilla gets the
//    official translation of that vanilla string;
//  • terms: short vanilla names (spells, conditions, abilities, items…) with
//    their official translation, offered to the model as glossary hints for
//    the strings that mention them.
// ─────────────────────────────────────────────────────────────────────────────

const TERM_EN_RE = /^[A-Z][A-Za-z'’-]*(?: [A-Za-z][A-Za-z'’-]*){0,3}$/;
const CYR_RE = /[А-Яа-яЁё]/;

function pickMajority(counts, minShare) {
  let best = null;
  let bestN = 0;
  let total = 0;
  for (const [value, n] of counts) {
    total += n;
    if (n > bestN) { best = value; bestN = n; }
  }
  return best !== null && bestN / total >= minShare ? { value: best, freq: total } : null;
}

/**
 * @param {Map<string,string>} vanEn  handle → English
 * @param {Map<string,string>} vanTr  handle → target language
 */
function buildVanillaMemory(vanEn, vanTr) {
  const byText = new Map();   // English text → Map(translation → count)
  const termCounts = new Map(); // lowercased English term → Map(translation → count)
  const termCase = new Map();   // lowercased → original casing

  for (const [uid, en] of vanEn) {
    const tr = vanTr.get(uid);
    const src = en.trim();
    if (!tr || !src) continue;

    let m = byText.get(src);
    if (!m) byText.set(src, (m = new Map()));
    m.set(tr, (m.get(tr) || 0) + 1);

    if (src.length >= 3 && src.length <= 40 && TERM_EN_RE.test(src)) {
      const t = tr.trim();
      if (t.length <= 60 && !t.includes('<') && CYR_RE.test(t)) {
        const key = src.toLowerCase();
        let tm = termCounts.get(key);
        if (!tm) termCounts.set(key, (tm = new Map()));
        tm.set(t, (tm.get(t) || 0) + 1);
        if (!termCase.has(key)) termCase.set(key, src);
      }
    }
  }

  const exact = new Map();
  for (const [src, m] of byText) {
    const pick = pickMajority(m, 0);
    if (pick) exact.set(src, pick.value);
  }

  const terms = new Map();
  for (const [key, m] of termCounts) {
    // Ambiguous terms (no clear majority translation) would mislead the model.
    const pick = pickMajority(m, 0.6);
    if (pick) terms.set(key, { en: termCase.get(key), tr: pick.value, freq: pick.freq });
  }
  return { exact, terms };
}

function visibleWords(text) {
  // Keep the text inside LSTags (it is real prose), drop the tags themselves.
  const visible = String(text).replace(/<[^>]+>/g, ' ');
  const words = [];
  const re = /[A-Za-z][A-Za-z'’-]*/g;
  let m;
  while ((m = re.exec(visible)) !== null) {
    const before = visible.slice(0, m.index).trimEnd();
    const sentenceStart = before === '' || /[.!?:;]$/.test(before);
    words.push({ w: m[0], lower: m[0].toLowerCase(), cap: /^[A-Z]/.test(m[0]), sentenceStart });
  }
  return words;
}

/**
 * Vanilla terms mentioned in the given texts, most specific first.
 * Single-word terms count only when capitalised mid-sentence ("gain Bless"),
 * so common words at the start of a sentence do not become glossary hints.
 * @returns {Array<[string, string]>} [english, translation] pairs
 */
function findTerms(texts, terms, max = 40) {
  if (!terms || terms.size === 0) return [];
  const hits = new Map();
  for (const text of texts) {
    const words = visibleWords(text);
    for (let i = 0; i < words.length; i++) {
      for (let n = Math.min(4, words.length - i); n >= 1; n--) {
        const slice = words.slice(i, i + n);
        const key = slice.map((x) => x.lower).join(' ');
        const term = terms.get(key);
        if (!term) continue;
        if (n === 1 && (!slice[0].cap || slice[0].sentenceStart || key.length < 4)) continue;
        const prev = hits.get(key);
        hits.set(key, { term, n, count: (prev?.count || 0) + 1 });
        break;
      }
    }
  }
  return [...hits.values()]
    .sort((a, b) => b.n - a.n || b.count - a.count || b.term.freq - a.term.freq)
    .slice(0, max)
    .map((h) => [h.term.en, h.term.tr]);
}

module.exports = { buildVanillaMemory, findTerms };
