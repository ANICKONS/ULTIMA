// Авто-перевод сборки в main: очередь из анализатора → общий `runTranslationJob` (маски,
// пачки, словарь, память, повторы) → журнал пачка за пачкой. Строки, которые не удалось
// перевести, тоже пишутся в журнал (без перевода): их видно при проверке, следующий запуск
// повторит их. Пауза — новые пачки не уходят; отмена — начатые пачки доходят до журнала.
import type { ModpackJob } from '@shared/modpacks';
import type { TranslationMemoryUnit, TranslationResult } from '@shared/translation';
import type { Logger } from '../../core/log-types';
import type { ModpackUnit } from '../../games/contract';
import { runTranslationJob, type PauseGate } from '../../translation/service';
import type { Glossary, TranslationEngine, TranslationProfile } from '../../translation/types';
import type { Journal, JournalInput } from './journal';

/** Оценка оставшегося времени — по скорости без пауз, после первых секунд работы. */
const ETA_WARMUP_MS = 3_000;
const ETA_MIN_DONE = 5;

export function createEta(now: () => number) {
  let active = 0;
  let last = now();
  let paused = false;
  let base: { at: number; done: number } | null = null;
  return (done: number, total: number, isPaused: boolean): number | null => {
    const at = now();
    if (!paused) active += at - last;
    last = at;
    paused = isPaused;
    if (base === null) {
      if (active >= ETA_WARMUP_MS) base = { at: active, done };
      return null;
    }
    const progressed = done - base.done;
    const elapsed = active - base.at;
    if (progressed < ETA_MIN_DONE || elapsed <= 0) return null;
    return Math.max(0, Math.round(((total - done) * elapsed) / progressed / 1000));
  };
}

export interface ModpackJobInput {
  jobId: string;
  engine: TranslationEngine;
  /** Подпись движка в журнале: модель или id движка. */
  engineLabel: string;
  profile: TranslationProfile;
  target: string;
  queue: readonly ModpackUnit[];
  glossary: Glossary | null;
  memory: readonly TranslationMemoryUnit[];
  journal: Journal;
  /**
   * «Перевести заново»: строка, которую перевести не удалось, остаётся с прежним черновиком —
   * неудача в журнал не пишется.
   */
  keepOnFailure?: boolean;
  /**
   * Прежний перевод строки по ключу — опора для ИИ (перевод мода, прежний перевод изменившейся
   * строки, наш перевод с ошибкой): модель сохраняет его формулировки и ставит разметку по
   * оригиналу.
   */
  references?: ReadonlyMap<string, { source: string; translation: string }>;
  /** Строки, перевод которых — исправление с ИИ (`r: 'ai'` в журнале, «Исправленные»). */
  repaired?: ReadonlySet<string>;
}

export interface ModpackJobControl {
  signal: AbortSignal;
  gate: PauseGate;
  onJob(job: ModpackJob): void;
  log: Logger;
  now?: () => number;
}

export async function runModpackJob(
  input: ModpackJobInput,
  control: ModpackJobControl,
): Promise<TranslationResult> {
  const now = control.now ?? Date.now;
  const byKey = new Map(input.queue.map((unit) => [unit.key, unit]));
  const eta = createEta(now);
  const startedAt = new Date(now()).toISOString();
  // Запись в журнал не удалась (диск полон) — задача останавливается: переводить в никуда
  // многочасовую очередь нельзя.
  const controller = new AbortController();
  const abort = () => controller.abort();
  control.signal.addEventListener('abort', abort, { once: true });
  let writeError: unknown = null;
  const writes: Promise<void>[] = [];
  // Решение человека во время задачи (оставить перевод мода, проверено, в очередь) — главнее
  // перевода, который движок вернёт для этой строки позже.
  const live = await input.journal.load();
  const startedTs = now();
  const decided = (key: string): boolean => {
    const record = live.get(key);
    return record !== undefined && record.ts >= startedTs && record.o !== 'ai';
  };

  const write = (records: JournalInput[]) => {
    if (records.length === 0) return;
    writes.push(
      input.journal.append(records).catch((error: unknown) => {
        writeError ??= error;
        controller.abort();
      }),
    );
  };

  try {
    const result = await runTranslationJob(
      {
        engine: input.engine,
        profile: input.profile,
        target: input.target,
        units: input.queue.map((unit) => {
          const reference = input.references?.get(unit.key);
          return {
            key: unit.key,
            text: unit.text,
            ...(reference === undefined ? {} : { reference }),
          };
        }),
        glossary: input.glossary,
        memory: input.memory,
      },
      {
        signal: controller.signal,
        gate: control.gate,
        onUnits: (event) => {
          const records: JournalInput[] = [];
          for (const item of event.translated) {
            const unit = byKey.get(item.key);
            if (unit === undefined || decided(unit.key)) continue;
            records.push({
              k: unit.key,
              h: unit.hash,
              s: unit.text,
              t: item.text,
              o: 'ai',
              e: input.engineLabel,
              ...(input.repaired?.has(unit.key) === true ? { r: 'ai' as const } : {}),
            });
          }
          for (const item of input.keepOnFailure === true ? [] : event.failed) {
            const unit = byKey.get(item.key);
            if (unit === undefined || decided(unit.key)) continue;
            records.push({
              k: unit.key,
              h: unit.hash,
              s: unit.text,
              t: null,
              o: 'ai',
              f: item.reason,
              e: input.engineLabel,
            });
          }
          write(records);
        },
        onProgress: ({ done, total, failed, paused }) => {
          control.onJob({
            jobId: input.jobId,
            done,
            total,
            failed,
            paused,
            startedAt,
            etaSec: eta(done, total, paused),
          });
        },
      },
      { log: control.log, now },
    );
    await Promise.all(writes);
    if (writeError !== null) throw writeError;
    return result;
  } finally {
    control.signal.removeEventListener('abort', abort);
  }
}
