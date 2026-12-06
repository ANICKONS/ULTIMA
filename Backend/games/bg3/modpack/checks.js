// ─────────────────────────────────────────────────────────────────────────────
//  checks.js — structural checks of a translated BG3 string against its source.
//
//  Severity:
//    error — the string is left out of the pack (the game shows the English
//            original instead of broken markup or missing numbers);
//    warn  — packed, but listed for human review.
// ─────────────────────────────────────────────────────────────────────────────

const { hasXmlInvalidChars } = require('./locaXml');

function count(re, text) {
  return (String(text).match(re) || []).length;
}

function multiset(re, text) {
  return (String(text).match(re) || []).map((s) => s.toLowerCase()).sort().join('|');
}

function visibleText(text) {
  return String(text)
    .replace(/<LSTag\b[^>]*>/gi, ' ')
    .replace(/<\/?[A-Za-z][^>]*>/g, ' ')
    .replace(/\[\d+\]|\{\d+\}/g, ' ');
}

const LATIN_WORD_RE = /\b[A-Za-z]{3,}\b/g;
const CYR_RE = /[А-Яа-яЁё]/;

/**
 * @param {string} source  English original
 * @param {string} target  translation
 * @returns {Array<{ code: string, severity: 'error'|'warn' }>}
 */
function checkTranslation(source, target) {
  const src = String(source ?? '');
  const trg = String(target ?? '');
  const issues = [];
  const add = (code, severity) => issues.push({ code, severity });

  if (src.trim() && !trg.trim()) {
    add('empty', 'error');
    return issues;
  }

  if (multiset(/\[\d+\]/g, src) !== multiset(/\[\d+\]/g, trg)) add('placeholders', 'error');
  if (multiset(/\{\d+\}/g, src) !== multiset(/\{\d+\}/g, trg)) add('braces', 'error');
  if (/\[T\d+(?::[^\]]*)?\]/.test(trg)) add('marker_leftover', 'error');

  // BG3 writes self-closing tags both as `<LSTag …/>` and `<LSTag …/LSTag>`.
  const lsBalance = (t) => count(/<LSTag\b/gi, t) - count(/<LSTag\b[^>]*?(?:\/>|\/LSTag>)/gi, t) - count(/<\/LSTag>/gi, t);
  // Unbalanced only counts against the translation when it is broken and the
  // source is not broken the same way (a translator fixing "<i>Leave.<i>" is fine).
  const broken = (trgBalance, srcBalance) => trgBalance !== 0 && trgBalance !== srcBalance;
  if (broken(lsBalance(trg), lsBalance(src))) add('lstag_unbalanced', 'error');
  else if (count(/<LSTag\b/gi, src) !== count(/<LSTag\b/gi, trg)) add('lstag_count', 'warn');

  for (const tag of ['b', 'i', 'u']) {
    const balance = (t) => count(new RegExp(`<${tag}(?:\\s[^>]*)?>`, 'gi'), t) - count(new RegExp(`</${tag}>`, 'gi'), t);
    if (broken(balance(trg), balance(src))) { add(`tag_${tag}_unbalanced`, 'error'); break; }
  }
  if (count(/<br\s*\/?>/gi, src) !== count(/<br\s*\/?>/gi, trg)) add('br_count', 'warn');

  if (hasXmlInvalidChars(trg)) add('invalid_chars', 'warn');

  const srcWords = count(LATIN_WORD_RE, visibleText(src));
  if (srcWords >= 2) {
    const trgVisible = visibleText(trg);
    if (trg.trim() === src.trim()) add('untranslated', 'warn');
    else if (!CYR_RE.test(trgVisible)) add('no_cyrillic', 'warn');
    else if (count(LATIN_WORD_RE, trgVisible) > Math.max(3, srcWords * 0.5)) add('latin_leftover', 'warn');
  }

  const ratio = trg.length / Math.max(src.length, 1);
  if (src.length > 30 && ratio < 0.35) add('too_short', 'warn');
  if (src.length > 10 && ratio > 3.5) add('too_long', 'warn');

  return issues;
}

function hasErrors(issues) {
  return Array.isArray(issues) && issues.some((i) => i.severity === 'error');
}

module.exports = { checkTranslation, hasErrors };
