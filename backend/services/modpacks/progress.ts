// Состояние строк сборки по журналу и анализатору, предзаполнение и очередь перевода.
import type { ModpackProgress } from '@shared/modpacks';
import type { TranslationMemoryUnit } from '@shared/translation';
import type { ModpackUnit } from '../../games/contract';
import type { MarkupGrammar } from '../../translation/types';
import {
  checkNative,
  checkTranslation,
  emptyProgress,
  isMarkupIssue,
  isQueued,
  isRequeued,
  unitState,
  type TranslationIssue,
  type UnitState,
} from './analyzer';
import type { JournalInput, JournalRecord } from './journal';

export interface Analysis {
  progress: ModpackProgress;
  states: UnitState[];
}

/** Ошибки переводов из модов: зависят только от скана, поэтому считаются один раз на скан. */
export function nativeIssuesOf(
  units: readonly ModpackUnit[],
  grammar: MarkupGrammar | null,
  language: string,
): TranslationIssue[][] {
  return units.map((unit) => checkNative(grammar, language, unit));
}

export function analyze(
  units: readonly ModpackUnit[],
  records: ReadonlyMap<string, JournalRecord>,
  grammar: MarkupGrammar | null,
  language: string,
  nativeIssues: readonly (readonly TranslationIssue[])[] = nativeIssuesOf(units, grammar, language),
): Analysis {
  const progress = emptyProgress();
  const states = units.map((unit, index) => {
    const record = records.get(unit.key);
    const state = unitState(unit, record, nativeIssues[index] ?? []);
    progress[state] += 1;
    if (state === 'translated' && record?.o === 'ai') progress.machine += 1;
    return state;
  });
  progress.strings = units.length;
  return { progress, states };
}

/**
 * Перевод мода с замечаниями только о разметке (теги игры или оформление) — с разметкой
 * нынешнего английского, если её можно перенести однозначно (`MarkupGrammar.transfer`); иначе
 * `null`.
 */
export function nativeWithMarkup(
  grammar: MarkupGrammar | null,
  unit: ModpackUnit,
  issues: readonly TranslationIssue[],
): string | null {
  if (grammar === null || unit.native === null) return null;
  if (issues.length === 0 || !issues.every(isMarkupIssue)) return null;
  return grammar.transfer(unit.text, unit.native.text, null);
}

/**
 * Перевод без движка для строк в очереди: перевод игры того же английского текста (разметка
 * сходится); прежний перевод, когда слова английского те же и поменялась только разметка
 * (наш — под прежний английский из журнала, перевод мода — с замечанием только о разметке);
 * наш перевод того же текста под другим contentuid. `transferred` — строк с перенесённой
 * разметкой.
 */
export function prefill(
  units: readonly ModpackUnit[],
  analysis: Analysis,
  records: ReadonlyMap<string, JournalRecord>,
  grammar: MarkupGrammar | null,
  language: string,
): { records: JournalInput[]; transferred: number } {
  const byHash = new Map<string, JournalRecord>();
  for (const record of records.values()) {
    if (record.t !== null && !byHash.has(record.h)) byHash.set(record.h, record);
  }
  const out: JournalInput[] = [];
  let transferred = 0;
  units.forEach((unit, index) => {
    const state = analysis.states[index];
    const record = records.get(unit.key);
    if (state === undefined || !isQueued(state) || isRequeued(unit, record)) return;
    const base = { k: unit.key, h: unit.hash, s: unit.text };
    if (
      unit.official !== null &&
      !checkTranslation(grammar, language, unit.text, unit.official).some(isMarkupIssue)
    ) {
      out.push({ ...base, t: unit.official, o: 'official' });
      return;
    }
    if (state === 'changed' && grammar !== null && record?.t != null) {
      const fixed = grammar.transfer(unit.text, record.t, record.s);
      if (fixed !== null) {
        out.push({
          ...base,
          t: fixed,
          o: record.o,
          ...(record.e === undefined ? {} : { e: record.e }),
        });
        transferred += 1;
        return;
      }
    }
    if (state === 'stale') {
      const fixed = nativeWithMarkup(grammar, unit, checkNative(grammar, language, unit));
      if (fixed !== null) {
        out.push({ ...base, t: fixed, o: 'native' });
        transferred += 1;
        return;
      }
    }
    const same = byHash.get(unit.hash);
    if (same?.t != null && same.k !== unit.key) {
      out.push({
        ...base,
        t: same.t,
        o: 'memory',
        ...(same.o === 'ai' ? { e: same.e ?? 'ai' } : {}),
      });
    }
  });
  return { records: out, transferred };
}

/**
 * Очередь авто-перевода: строки, которые перекрывают текст игры, первыми; дальше — по модам в
 * порядке загрузки, чтобы строки одного мода переводились рядом (единообразие).
 */
export function queueOf(units: readonly ModpackUnit[], analysis: Analysis): ModpackUnit[] {
  return units
    .map((unit, index) => ({ unit, index, state: analysis.states[index] }))
    .filter((item) => item.state !== undefined && isQueued(item.state))
    .sort(
      (a, b) =>
        Number(b.unit.vanilla) - Number(a.unit.vanilla) ||
        (a.unit.mods.at(-1) ?? 0) - (b.unit.mods.at(-1) ?? 0) ||
        a.index - b.index,
    )
    .map((item) => item.unit);
}

/** Память переводов сборки: правки человека и переводы модов раньше машинного перевода. */
export function memoryOf(
  units: readonly ModpackUnit[],
  analysis: Analysis,
  records: ReadonlyMap<string, JournalRecord>,
): TranslationMemoryUnit[] {
  const out: TranslationMemoryUnit[] = [];
  units.forEach((unit, index) => {
    const state = analysis.states[index];
    const record = records.get(unit.key);
    if (state === 'translated' && record?.t != null && record.t.trim() !== '') {
      out.push({
        text: unit.text,
        translation: record.t,
        ...(record.o === 'ai' ? { machine: true } : {}),
      });
    } else if (state === 'native' && unit.native !== null) {
      out.push({ text: unit.text, translation: unit.native.text });
    }
  });
  return out;
}
