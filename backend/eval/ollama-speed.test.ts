// Скорость локального ИИ при разных настройках сервера: слоты `OLLAMA_NUM_PARALLEL`, запросов
// сразу и контекст запроса. Свой сервер Ollama на отдельном порту (уже запущенную Ollama не
// трогает), тот же набор строк, что у `npm run eval` (описания из игры и их официальный
// перевод), — время и chrF++ на каждую настройку. Только вручную, на машине с видеокартой:
// `ULTIMA_LIVE_OLLAMA_BENCH=1 npx vitest run backend/eval/ollama-speed`.
// Ещё: ULTIMA_OLLAMA_EXE (путь к ollama.exe), ULTIMA_BENCH_LINES (строк, по умолчанию 60),
// ULTIMA_BENCH_MODEL. ULTIMA_BENCH_SPEC — типы спекулятивного декодирования llama-server через
// запятую (`ngram-simple,ngram-mod`): тогда замер — нынешняя настройка без них и с каждым. Сама
// Ollama передаёт `--spec-type` только для MTP и EAGLE3; остальные — переменной
// LLAMA_ARG_SPEC_TYPE, которую llama-server берёт из окружения `ollama serve`.
import { spawn, type ChildProcess } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { OfficialDictionarySchema } from '@shared/dictionary';
import { createMemoryLogger } from '../../tests/helpers/temp';
import { bg3 } from '../games/bg3';
import { bg3TaggedSpans } from '../games/bg3/official-dictionary';
import { createOllamaClient } from '../services/ai/ollama-client';
import { createOllamaEngine } from '../translation/engines/ollama';
import { createGlossary } from '../translation/glossary';
import { minePhrases } from '../translation/phrases';
import { buildEvalSet } from './eval-set';
import { runEval } from './run-eval';

const LIVE = process.env.ULTIMA_LIVE_OLLAMA_BENCH === '1';
const PORT = 11435;
const BASE = `http://127.0.0.1:${PORT}`;
const MODEL = process.env.ULTIMA_BENCH_MODEL ?? 'hf.co/tencent/Hy-MT3-7B-GGUF:Q8_0';
const LINES = Number(process.env.ULTIMA_BENCH_LINES ?? 60);
const APPDATA = process.env.APPDATA ?? '';
const EXE =
  process.env.ULTIMA_OLLAMA_EXE ?? join(APPDATA, 'ULTIMA-dev', 'Ollama Core', 'ollama.exe');

interface Setup {
  /** Слотов у сервера. */
  parallel: number;
  /** Запросов сразу от ULTIMA. */
  concurrency: number;
  /** Контекст запроса, токены. */
  context: number;
  /** Спекулятивное декодирование llama-server (`LLAMA_ARG_SPEC_TYPE`). */
  spec?: string;
}

const SPEC = (process.env.ULTIMA_BENCH_SPEC ?? '').split(',').filter((type) => type !== '');
const CURRENT: Setup = { parallel: 4, concurrency: 4, context: 4096 };
/** Журнал сервера: из него — статистика спекулятивного декодирования. */
const SERVER_LOG = join(tmpdir(), 'ultima-ollama-speed-server.log');

/** Нынешняя настройка первой: с ней сравниваются остальные. */
const SETUPS: readonly Setup[] =
  SPEC.length > 0
    ? [CURRENT, ...SPEC.map((spec) => ({ ...CURRENT, spec }))]
    : [
        { parallel: 1, concurrency: 2, context: 4096 },
        { parallel: 2, concurrency: 2, context: 4096 },
        { parallel: 4, concurrency: 4, context: 4096 },
        { parallel: 4, concurrency: 4, context: 2048 },
        { parallel: 6, concurrency: 6, context: 2048 },
      ];

async function serve(setup: Setup): Promise<ChildProcess> {
  const log = openSync(SERVER_LOG, 'w');
  const child = spawn(EXE, ['serve'], {
    env: {
      ...process.env,
      OLLAMA_HOST: `127.0.0.1:${PORT}`,
      OLLAMA_FLASH_ATTENTION: '1',
      OLLAMA_KV_CACHE_TYPE: 'q8_0',
      OLLAMA_NUM_PARALLEL: String(setup.parallel),
      ...(setup.spec === undefined ? {} : { LLAMA_ARG_SPEC_TYPE: setup.spec }),
    },
    stdio: ['ignore', 'ignore', log],
    windowsHide: true,
  });
  closeSync(log);
  const until = Date.now() + 30_000;
  while (Date.now() < until) {
    try {
      const response = await fetch(`${BASE}/api/version`);
      if (response.ok) return child;
    } catch {
      // ещё не слушает
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  child.kill();
  throw new Error('Ollama did not start');
}

async function stop(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return;
  await new Promise<void>((resolve) => {
    child.once('exit', () => resolve());
    // Дерево процессов: у `ollama serve` свой процесс модели.
    spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
  });
}

describe.skipIf(!LIVE)('Ollama: скорость при разных настройках', () => {
  it(
    'слоты, запросы сразу и контекст',
    async () => {
      const file = join(APPDATA, 'ULTIMA-dev', 'dictionary', 'BG3', 'official.ru.json');
      const official = OfficialDictionarySchema.parse(JSON.parse(await readFile(file, 'utf8')));
      const glossary = createGlossary({
        official,
        user: [],
        taggedSpans: bg3TaggedSpans,
        phrases: minePhrases(official.texts),
      });
      const items = buildEvalSet(official.texts, { exact: (text) => glossary.exact(text) }).slice(
        0,
        LINES,
      );
      const profile = bg3.translation;
      if (profile === undefined) throw new Error('no profile');
      const client = createOllamaClient({ fetch: (url, init) => fetch(url, init), baseUrl: BASE });

      const rows: string[] = [];
      for (const setup of SETUPS) {
        const child = await serve(setup);
        try {
          // Модель загружается до замера: время загрузки — не скорость перевода.
          await client.generate({
            model: MODEL,
            prompt: 'Hello',
            options: { num_ctx: setup.context, num_predict: 4 },
            signal: AbortSignal.timeout(120_000),
          });
          const [score] = await runEval({
            items,
            engines: [
              {
                name: 'bench',
                engine: createOllamaEngine({
                  client,
                  model: MODEL,
                  prompt: 'hy-mt',
                  concurrency: setup.concurrency,
                  contextLength: setup.context,
                }),
              },
            ],
            profile,
            glossary,
            target: 'ru',
            log: createMemoryLogger(),
          });
          if (score === undefined) throw new Error('no score');
          const failed = Object.values(score.failures).reduce((sum, count) => sum + count, 0);
          rows.push(
            [
              `слотов ${setup.parallel}`,
              `сразу ${setup.concurrency}`,
              `контекст ${setup.context}`,
              ...(setup.spec === undefined ? [] : [`спекуляция ${setup.spec}`]),
              `${score.seconds.toFixed(1)} с`,
              `${((score.seconds * 1000) / items.length).toFixed(0)} мс/строка`,
              `chrF++ ${score.chrf.toFixed(1)}`,
              `неудач ${failed}`,
            ].join(' | '),
          );
        } finally {
          await stop(child);
        }
        if (setup.spec !== undefined) {
          // Принято ли черновиков и не отказался ли llama-server от спекуляции.
          const log = await readFile(SERVER_LOG, 'utf8').catch(() => '');
          const lines = log.split(/\r?\n/).filter((line) => /accept|speculative|spec /i.test(line));
          rows.push(...lines.slice(-6).map((line) => `    ${line.trim().slice(0, 240)}`));
        }
      }
      // Вывод консоли тесты прячут: итог — файлом во временной папке.
      const report = `${items.length} строк, ${MODEL}\n${rows.join('\n')}\n`;
      await writeFile(join(tmpdir(), 'ultima-ollama-speed.txt'), report, 'utf8');
      expect(rows.filter((row) => row.startsWith('слотов'))).toHaveLength(SETUPS.length);
    },
    60 * 60_000,
  );
});
