// Общая часть подсказки для моделей, которые следуют инструкциям (instruct-модели Ollama и
// облачные модели): кто переводит и правила разметки.
//
// Правила — только для той разметки, что есть в тексте. Проба Gemma 4 12B на 30 строках
// BarbarianSubclasses (декабрь 2026): со всеми правилами всегда разметка сошлась в 17 строках
// из 30 — модель оборачивала метками слова в строках без меток («Сдерживаемый
// <gN>Предками-защитниками</gN>»); с правилами по содержимому — 27, и ещё «Do not wrap any
// other words in tags» — 28.
import { findLanguage } from '@shared/languages';

export const languageName = (code: string): string => findLanguage(code)?.englishName ?? code;

export function localizerIntro(source: string, target: string): string {
  const to = languageName(target);
  return `You are a senior video-game localizer. Translate Baldur's Gate 3 mod text (D&D 5e rules) from ${languageName(source)} into ${to}, matching the terminology and tone of the official ${to} localization of the game.`;
}

const SPANS =
  '<gN>…</gN> wraps a game term or a formatted span. Output every <gN> and </gN> exactly once with the same N; translate and inflect the words inside; you may move the whole span. Never leave a span empty: if you rephrase, wrap the word that carries the term. Do not wrap any other words in tags. Do not add quotation marks around terms.';
const ICONS = '<xN/> is an icon: copy each exactly once.';
const BREAKS = '<br> is a line break: keep the same number in the same order.';
const VALUES = '[1], [2] and {0} are values inserted by the game: copy them unchanged.';

/** Правила разметки, которая есть в текстах (`- …` по строке). */
export function markupRules(texts: readonly string[]): string[] {
  const has = (pattern: RegExp) => texts.some((text) => pattern.test(text));
  return [
    ...(has(/<g\d+>/) ? [SPANS] : []),
    ...(has(/<x\d+\/>/) ? [ICONS] : []),
    ...(has(/<br>/) ? [BREAKS] : []),
    ...(has(/\[\d+\]|\{\d+/) ? [VALUES] : []),
  ].map((rule) => `- ${rule}`);
}
