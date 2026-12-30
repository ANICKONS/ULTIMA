// Локальный ИИ через Ollama: строка за строкой (переводчики Hy-MT3 обучены на одиночных
// фрагментах, а у instruct-моделей так проще удержать разметку). Пачки и JSON — для облачных
// моделей. Проба на строках BG3 (декабрь 2026): Hy-MT3 7B сохраняет метки <gN>, <xN/>, <br>,
// [1] и знает термины игры («Безрассудная атака»); подсказки «сохраняй теги» и «фон» ему
// вредят — он переводит саму подсказку или хуже склеивает термины. Поэтому — шаблоны из
// README, а строку, не прошедшую проверку, — ещё раз другим шаблоном (HY_MT_ATTEMPTS).
import type { ModelPrompt } from '@shared/ai';
import { OLLAMA_SLOTS, OllamaError, type OllamaClient } from '../../services/ai/ollama-client';
import { EngineError, type EngineTerm, type TranslationEngine } from '../types';
import { languageName, localizerIntro, markupRules } from './prompt';

type HyMtTemplate = 'default' | 'delimiters';

interface HyMtAttempt {
  template: HyMtTemplate;
  temperature: number;
  /** Абзацы строки (между `<br>`) — отдельными запросами. */
  split?: boolean;
}

/**
 * Заходы Hy-MT3 на одну строку. Первый — обычный шаблон README: на большинстве строк он
 * лучше и переводит термины в тегах. Повторы — строка не прошла проверку (метка потеряна,
 * слово выпало из тега): шаблон README «Delimiters» в стиле официальной локализации, затем
 * по абзацам, затем выше температура. Проба на трудных строках BG3 (декабрь 2026): метки
 * целы у README 0.2 — 7 из 24, README 0.7 — 11/24, «Delimiters» 0.2 — 15/24, по абзацам
 * README 0.2 — 21/24 (строки с `<br>`). Первым заходом «Delimiters» не годится: оставляет
 * имена в тегах по-английски и чаще переходит на «ты».
 */
const HY_MT_ATTEMPTS: readonly HyMtAttempt[] = [
  { template: 'default', temperature: 0.2 },
  { template: 'delimiters', temperature: 0.2 },
  { template: 'default', temperature: 0.2, split: true },
  { template: 'delimiters', temperature: 0.7 },
  { template: 'default', temperature: 0.7, split: true },
];
const INSTRUCT_TEMPERATURES = [0.2, 0.5, 0.8];

/** Строка по абзацам: `<br>` и пробелы вокруг остаются разделителями, абзацы без букв — как есть. */
const PARAGRAPH_BREAK = /((?:\s*<br>\s*)+)/;
const isBreak = (part: string): boolean => /^(?:\s*<br>\s*)+$/.test(part);
const LETTER = /\p{L}/u;

/**
 * Шаблон Hy-MT3 (chat_template из GGUF): одна реплика пользователя без system. Термины
 * словаря — шаблоном README «Terminology» перед обычным. Проба на двух модах (306 строк):
 * официальные термины в переводе 213 из 221 против 111 без них, метки целы во всех строках.
 * «Delimiters» терминов не берёт: это повтор для трудной разметки.
 */
function hyMtPrompt(
  text: string,
  target: string,
  template: HyMtTemplate,
  references: readonly EngineTerm[],
): string {
  const to = languageName(target);
  if (template === 'delimiters') {
    return `<|startoftext|>Please accurately translate the following text into ${to} in the style of an official video game localization.You must retain the exact same number of delimiters in the translation. Strictly do not omit, escape, or translate these symbols, and pay close attention to their placement.${text}<|extra_0|>`;
  }
  // «В стиле официальной локализации игры»: на «ты» в описаниях — 2 строки из 42 против 10
  // без него (проба на двух модах, декабрь 2026), метки целы.
  const task = `Translate the following text into ${to} in the style of an official video game localization. Note that you must ONLY output the translated result without any additional explanation:\n\n`;
  if (references.length === 0) return `<|startoftext|>${task}${text}<|extra_0|>`;
  const reference = references
    .map((term) => `${term.source} translates to ${term.target}`)
    .join('\n');
  return `<|startoftext|>Reference the following translations:\n${reference}\n${task}${text}<|extra_0|>`;
}

/** Термины, которые встречаются в куске строки (абзац при переводе по абзацам). */
const termsIn = (text: string, terms: readonly EngineTerm[]): EngineTerm[] => {
  const lower = text.toLowerCase();
  return terms.filter((term) => lower.includes(term.source.toLowerCase()));
};

function instructSystem(
  source: string,
  target: string,
  text: string,
  terms: readonly EngineTerm[],
  examples: readonly EngineTerm[],
  reference?: EngineTerm,
): string {
  const to = languageName(target);
  const glossary =
    terms.length === 0
      ? []
      : [
          `Official ${to} terms of the game (inflect them to fit the sentence):`,
          ...terms.map((term) => `- ${term.source} → ${term.target}`),
        ];
  const memory =
    examples.length === 0
      ? []
      : [
          'Similar sentences were already translated: reuse their terms and style, but translate the meaning of this text. Where it differs from an example (another creature, name, number or action), follow the text; never copy an example translation:',
          ...examples.map((example) => `- ${example.source} → ${example.target}`),
        ];
  const earlier =
    reference === undefined
      ? []
      : [
          `An earlier ${to} translation of an earlier version of this text (it may be outdated or have lost its markup): keep its wording and terms where they still match the text, translate what changed, and place every mark exactly as in the text:`,
          `- ${reference.source} → ${reference.target}`,
        ];
  return [
    localizerIntro(source, target),
    'Rules:',
    ...markupRules([text]),
    '- Output only the translation: no quotes, notes or the original text.',
    ...glossary,
    ...memory,
    ...earlier,
  ].join('\n');
}

/** Кавычки вокруг всего ответа, которых не было в исходнике, — привычка моделей. */
function cleanup(output: string, source: string): string {
  const text = output.trim();
  const pairs: [string, string][] = [
    ['"', '"'],
    ['«', '»'],
    ['“', '”'],
  ];
  for (const [open, close] of pairs) {
    if (
      text.length > 1 &&
      text.startsWith(open) &&
      text.endsWith(close) &&
      !source.trim().startsWith(open)
    ) {
      return text.slice(open.length, -close.length).trim();
    }
  }
  return text;
}

/**
 * Запросов сразу: столько слотов у Ollama, которую запускает ULTIMA (`OLLAMA_SLOTS`). У чужой
 * Ollama слотов может быть меньше — лишние запросы просто ждут в её очереди.
 */
export const OLLAMA_CONCURRENCY = OLLAMA_SLOTS;
/**
 * Контекст запроса (токены): строка, термины, примеры и ответ. 2048 быстрее лишь на 3 % (замер
 * у `OLLAMA_SLOTS`), а длинное описание мода с переводом в него может не влезть; смена
 * контекста между запросами перезагружает модель — поэтому один на все строки.
 */
export const OLLAMA_CONTEXT = 4096;

export function createOllamaEngine(options: {
  client: OllamaClient;
  /** Имя модели в Ollama. */
  model: string;
  prompt: ModelPrompt;
  /** Запросов сразу: по числу слотов сервера (`OLLAMA_NUM_PARALLEL`), больше — ждут в очереди. */
  concurrency?: number;
  /** Контекст запроса, токены. */
  contextLength?: number;
}): TranslationEngine {
  const { client, model, prompt } = options;
  const numCtx = options.contextLength ?? OLLAMA_CONTEXT;
  const attempts = prompt === 'hy-mt' ? HY_MT_ATTEMPTS.length : INSTRUCT_TEMPERATURES.length;
  return {
    id: 'ollama',
    // Строка за строкой, несколько запросов сразу: Ollama держит их в одной загруженной модели
    // (слоты `OLLAMA_NUM_PARALLEL`). Примеры из памяти переводов: похожие строки в моде
    // переводятся одинаково.
    limits: {
      maxItems: 1,
      maxChars: 100_000,
      concurrency: options.concurrency ?? OLLAMA_CONCURRENCY,
      contentRetries: attempts - 1,
      examples: true,
      terms: true,
    },

    async translate({ items, source, target, signal, attempt }) {
      const results = new Map<string, string | null>();
      const at = Math.min(Math.max(attempt ?? 0, 0), attempts - 1);
      const hyMt = HY_MT_ATTEMPTS[at] ?? { template: 'default', temperature: 0.2 };

      const generate = async (text: string, terms: readonly EngineTerm[]): Promise<string> =>
        cleanup(
          await client.generate({
            model,
            prompt: hyMtPrompt(text, target, hyMt.template, terms),
            // Рекомендации Tencent для 7B; первый заход — с температурой ниже.
            options: {
              temperature: hyMt.temperature,
              top_p: 0.6,
              top_k: 20,
              repeat_penalty: 1.05,
              num_ctx: numCtx,
              num_predict: 2048,
            },
            signal,
          }),
          text,
        );
      // Примеры из памяти — после терминов: термин короче и точнее, пример задаёт формулировку.
      // Прежний перевод строки — последним, той же парой «английский → перевод»: Hy-MT берёт из
      // неё формулировки, а метки ставит по тексту. По абзацам — без него (он на всю строку).
      const hyMtTranslate = async (
        text: string,
        terms: readonly EngineTerm[],
        examples: readonly EngineTerm[],
        reference: EngineTerm | undefined,
      ): Promise<string> => {
        if (hyMt.split !== true) {
          return generate(text, [
            ...terms,
            ...examples,
            ...(reference === undefined ? [] : [reference]),
          ]);
        }
        const parts = text.split(PARAGRAPH_BREAK);
        const out: string[] = [];
        for (const part of parts) {
          out.push(
            isBreak(part) || !LETTER.test(part) ? part : await generate(part, termsIn(part, terms)),
          );
        }
        return out.join('');
      };
      const chat = async (
        text: string,
        terms: readonly EngineTerm[],
        examples: readonly EngineTerm[],
        reference: EngineTerm | undefined,
      ): Promise<string> =>
        cleanup(
          await client.chat({
            model,
            messages: [
              {
                role: 'system',
                content: instructSystem(source, target, text, terms, examples, reference),
              },
              { role: 'user', content: text },
            ],
            options: {
              temperature: INSTRUCT_TEMPERATURES[at] ?? 0.2,
              top_p: 0.9,
              top_k: 40,
              repeat_penalty: 1.0,
              num_ctx: numCtx,
              num_predict: 2048,
            },
            signal,
          }),
          text,
        );

      for (const item of items) {
        try {
          results.set(
            item.id,
            prompt === 'hy-mt'
              ? await hyMtTranslate(
                  item.text,
                  item.terms ?? [],
                  item.examples ?? [],
                  item.reference,
                )
              : await chat(item.text, item.terms ?? [], item.examples ?? [], item.reference),
          );
        } catch (error) {
          if (signal.aborted) throw error;
          if (error instanceof OllamaError) {
            // Модели нет или Ollama отказала — повторять бессмысленно.
            if (error.status === 404 || error.status === 400) {
              throw new EngineError(error.message, 'rejected', false, null, { cause: error });
            }
            throw new EngineError(error.message, 'network', true, null, { cause: error });
          }
          // Сервер не отвечает: связь.
          throw new EngineError('Ollama is unreachable', 'network', true, null, { cause: error });
        }
      }
      return results;
    },
  };
}
