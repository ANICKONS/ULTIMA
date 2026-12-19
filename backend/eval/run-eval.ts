// Прогон эталонного набора: каждый движок переводит те же строки тем же сервисом перевода, что
// и в редакторе (словарь, проверки разметки, повторы), но без памяти переводов: в ней лежат
// эти же тексты игры, и движок просто повторил бы официальный перевод.
import type { TranslationFailure } from '@shared/translation';
import type { Logger } from '../core/log-types';
import { createPauseGate, runTranslationJob } from '../translation/service';
import type { Glossary, TranslationEngine, TranslationProfile } from '../translation/types';
import type { EvalCategory, EvalItem } from './eval-set';
import { chrfPlusPlus, hasLatinResidue, tagAgreement } from './metrics';

export interface EvalEngine {
  /** Подпись в отчёте: «Hy-MT3 7B», «Gemini · gemini-4-hydrogen». */
  name: string;
  engine: TranslationEngine;
}

export interface EvalLine {
  id: string;
  category: EvalCategory;
  source: string;
  reference: string;
  output: string | null;
  failure: TranslationFailure | null;
}

export interface EngineScore {
  name: string;
  status: 'done' | 'cancelled' | 'stopped';
  /** Ответ сервиса, если задача остановилась. */
  detail: string | null;
  seconds: number;
  total: number;
  translated: number;
  failures: Partial<Record<TranslationFailure, number>>;
  /** chrF++ по всем строкам: непереведённая строка — пустая. */
  chrf: number;
  /** chrF++ только по переведённым. */
  chrfTranslated: number;
  /** chrF++ по видам строк (по всем строкам вида). */
  chrfByCategory: Partial<Record<EvalCategory, number>>;
  tags: { pairs: number; sameWords: number; sameForm: number };
  /** Строк с «ты» в описании. */
  informal: number;
  /** Строк с латиницей, которой нет в официальном переводе. */
  latin: number;
  lines: EvalLine[];
}

export async function runEval(options: {
  items: readonly EvalItem[];
  engines: readonly EvalEngine[];
  profile: TranslationProfile;
  glossary: Glossary | null;
  target: string;
  log: Logger;
  now?: () => number;
}): Promise<EngineScore[]> {
  const now = options.now ?? Date.now;
  const scores: EngineScore[] = [];
  for (const { name, engine } of options.engines) {
    options.log.info('eval: engine', { name, lines: options.items.length });
    const outputs = new Map<string, string>();
    const failures = new Map<string, TranslationFailure>();
    const started = now();
    const result = await runTranslationJob(
      {
        engine,
        profile: options.profile,
        target: options.target,
        units: options.items.map((item) => ({ key: item.id, text: item.source })),
        ...(options.glossary === null ? {} : { glossary: options.glossary }),
      },
      {
        signal: new AbortController().signal,
        gate: createPauseGate(),
        onUnits: (event) => {
          for (const unit of event.translated) outputs.set(unit.key, unit.text);
          for (const unit of event.failed) failures.set(unit.key, unit.reason);
        },
        onProgress: () => undefined,
      },
      { log: options.log },
    );
    const seconds = (now() - started) / 1000;
    const lines: EvalLine[] = options.items.map((item) => ({
      ...item,
      output: outputs.get(item.id) ?? null,
      failure: failures.get(item.id) ?? null,
    }));
    const translated = lines.filter((line) => line.output !== null);
    const failureCounts: Partial<Record<TranslationFailure, number>> = {};
    for (const reason of failures.values())
      failureCounts[reason] = (failureCounts[reason] ?? 0) + 1;
    const byCategory: Partial<Record<EvalCategory, number>> = {};
    for (const category of new Set(lines.map((line) => line.category))) {
      const group = lines.filter((line) => line.category === category);
      byCategory[category] = chrfPlusPlus(
        group.map((line) => line.output ?? ''),
        group.map((line) => line.reference),
      );
    }
    const tags = { pairs: 0, sameWords: 0, sameForm: 0 };
    for (const line of translated) {
      const agreement = tagAgreement(line.output ?? '', line.reference);
      tags.pairs += agreement.pairs;
      tags.sameWords += agreement.sameWords;
      tags.sameForm += agreement.sameForm;
    }
    scores.push({
      name,
      status: result.status,
      detail: result.detail,
      seconds,
      total: lines.length,
      translated: translated.length,
      failures: failureCounts,
      chrf: chrfPlusPlus(
        lines.map((line) => line.output ?? ''),
        lines.map((line) => line.reference),
      ),
      chrfTranslated: chrfPlusPlus(
        translated.map((line) => line.output ?? ''),
        translated.map((line) => line.reference),
      ),
      chrfByCategory: byCategory,
      tags,
      informal: translated.filter((line) =>
        (
          options.profile.style?.warnings(options.target, line.source, line.output ?? '') ?? []
        ).includes('informal'),
      ).length,
      latin: translated.filter((line) => hasLatinResidue(line.output ?? '', line.reference)).length,
      lines,
    });
  }
  return scores;
}

const CATEGORY_NAMES: Readonly<Record<EvalCategory, string>> = {
  tags: 'с тегами',
  breaks: 'с переносами',
  values: 'с [n]',
  names: 'названия',
  plain: 'простые',
};

const percent = (part: number, whole: number): string =>
  whole === 0 ? '—' : `${Math.round((100 * part) / whole)} %`;
const fixed = (value: number): string => value.toFixed(1);

/** Отчёт в Markdown: таблица движков, chrF++ по видам строк и худшие строки каждого движка. */
export function formatReport(options: {
  scores: readonly EngineScore[];
  items: readonly EvalItem[];
  when: Date;
  game: string;
}): string {
  const { scores, items } = options;
  const categories = (Object.keys(CATEGORY_NAMES) as EvalCategory[]).filter((category) =>
    items.some((item) => item.category === category),
  );
  const counts = categories
    .map(
      (category) =>
        `${CATEGORY_NAMES[category]} ${items.filter((item) => item.category === category).length}`,
    )
    .join(', ');
  const out: string[] = [
    `# Эталонный набор ${options.game}: ${options.when.toISOString().slice(0, 16).replace('T', ' ')}`,
    '',
    `Строк: ${items.length} (${counts}). Образец — официальный перевод игры; память переводов выключена.`,
    'chrF++ — близость к официальному переводу (0–100). «Слова в тегах» — тот же термин, что в официальном тексте (любой падеж); «форма» — то же слово в той же форме.',
    '',
    '| Движок | Переведено | chrF++ | chrF++ переведённых | Слова в тегах | Форма в тегах | «ты» | Латиница | Время |',
    '|---|---|---|---|---|---|---|---|---|',
    ...scores.map(
      (score) =>
        `| ${score.name}${score.status === 'stopped' ? ' (остановлен)' : ''} | ${score.translated} из ${score.total} | ${fixed(score.chrf)} | ${fixed(score.chrfTranslated)} | ${percent(score.tags.sameWords, score.tags.pairs)} | ${percent(score.tags.sameForm, score.tags.pairs)} | ${score.informal} | ${score.latin} | ${Math.round(score.seconds)} с |`,
    ),
    '',
    `| Движок | ${categories.map((category) => CATEGORY_NAMES[category]).join(' | ')} |`,
    `|---|${categories.map(() => '---').join('|')}|`,
    ...scores.map(
      (score) =>
        `| ${score.name} | ${categories.map((category) => fixed(score.chrfByCategory[category] ?? 0)).join(' | ')} |`,
    ),
  ];
  for (const score of scores) {
    const failures = Object.entries(score.failures)
      .map(([reason, count]) => `${reason} ${count}`)
      .join(', ');
    out.push('', `## ${score.name}`, '');
    if (score.detail !== null) out.push(`Остановлен: ${score.detail}`, '');
    if (failures !== '') out.push(`Не переведены: ${failures}.`, '');
    const worst = score.lines
      .filter((line) => line.output !== null)
      .map((line) => ({ line, chrf: chrfPlusPlus([line.output ?? ''], [line.reference]) }))
      .sort((a, b) => a.chrf - b.chrf)
      .slice(0, 5);
    if (worst.length > 0) out.push('Самые далёкие от официального:', '');
    // Строки — кодом: иначе просмотрщик Markdown примет LSTag за HTML и спрячет его.
    const code = (text: string) => `\`${text.replace(/`/g, "'")}\``;
    for (const { line, chrf } of worst) {
      out.push(
        `- ${fixed(chrf)} · ${code(line.source)}`,
        `  - игра: ${code(line.reference)}`,
        `  - движок: ${code(line.output ?? '')}`,
      );
    }
  }
  return `${out.join('\n')}\n`;
}
