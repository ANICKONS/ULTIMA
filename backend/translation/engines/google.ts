// Бесплатный Google Переводчик: тот же вызов `batchexecute`, что у сайта translate.google.com
// (через него работала библиотека 1.x `google-translate-api-x`). Одна строка в запросе — один
// элемент пачки: до 20 строк за раз вместо запроса на строку. Ключ не нужен; без договора
// Google может ограничить частые запросы (429), тогда задача ждёт и повторяет.
import { EngineError, type EngineItem, type TranslationEngine } from '../types';

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const RPC = 'MkEWBc';
const TIMEOUT_MS = 30_000;

/** Коды языков ULTIMA → Google. */
const GOOGLE_CODE: Readonly<Record<string, string>> = { zh: 'zh-CN' };
/** Языки, где предложения пишутся без пробела между ними. */
const NO_SPACE_BETWEEN_SENTENCES = new Set(['ja', 'zh']);

function retryAfter(response: Response): number | null {
  const header = response.headers.get('retry-after');
  if (header === null) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(header);
  return Number.isNaN(at) ? null : Math.max(0, at - Date.now());
}

/** Перевод приходит по предложениям без пробелов между ними; перенос строки — в начале части. */
function joinParts(parts: readonly string[], target: string): string {
  const glue = NO_SPACE_BETWEEN_SENTENCES.has(target) ? '' : ' ';
  let out = '';
  for (const part of parts) {
    // Перед переносом `<br>` и после пробела склеиваем как есть: пробел там лишний.
    if (out === '' || /\s$/.test(out) || /^(\s|<br>)/.test(part)) out += part;
    else out += glue + part;
  }
  return out;
}

function parseResponse(raw: string, target: string): Map<number, string | null> {
  const results = new Map<number, string | null>();
  // Ответ начинается с `)]}'` и идёт строками-чанками; перевод — в элементах `wrb.fr`.
  for (const line of raw.slice(raw.indexOf('\n') + 1).split('\n')) {
    if (!line.startsWith('[')) continue;
    const chunk = JSON.parse(line) as unknown[];
    for (const entry of chunk) {
      if (!Array.isArray(entry) || entry[0] !== 'wrb.fr') continue;
      const id = Number.parseInt(String(entry.at(-1)), 36);
      if (!Number.isInteger(id)) continue;
      const payload: unknown = entry[2];
      if (typeof payload !== 'string') {
        results.set(id, null);
        continue;
      }
      const data = JSON.parse(payload) as unknown;
      // data[1][0][0][5] — части перевода по предложениям, data[1][0][0][0] — весь текст.
      const node = (data as unknown[][][][] | null)?.[1]?.[0]?.[0] as unknown[] | undefined;
      const parts = node?.[5];
      if (Array.isArray(parts)) {
        const texts = parts
          .map((part: unknown) => (Array.isArray(part) ? part[0] : null))
          .filter((part): part is string => typeof part === 'string' && part !== '');
        results.set(id, texts.length > 0 ? joinParts(texts, target) : null);
      } else {
        results.set(id, typeof node?.[0] === 'string' ? node[0] : null);
      }
    }
  }
  return results;
}

export function createGoogleEngine(options: { fetch: Fetch; tld?: string }): TranslationEngine {
  const host = `https://translate.google.${options.tld ?? 'com'}`;
  return {
    id: 'google',
    limits: { maxItems: 20, maxChars: 4000, concurrency: 2 },

    async translate({ items, source, target, signal }) {
      const to = GOOGLE_CODE[target] ?? target;
      const from = GOOGLE_CODE[source] ?? source;
      const freq = items.map((item: EngineItem, at) => [
        RPC,
        JSON.stringify([[item.text, from, to, false], [null]]),
        null,
        at.toString(36),
      ]);
      const query = new URLSearchParams({
        rpcids: RPC,
        'source-path': '/',
        'f.sid': '',
        bl: '',
        hl: 'en-US',
        'soc-app': '1',
        'soc-platform': '1',
        'soc-device': '1',
        _reqid: String(1000 + Math.floor(Math.random() * 9000)),
        rt: 'c',
      });
      let response: Response;
      try {
        response = await options.fetch(
          `${host}/_/TranslateWebserverUi/data/batchexecute?${query.toString()}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
            body: `f.req=${encodeURIComponent(JSON.stringify([freq]))}&`,
            signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
          },
        );
      } catch (error) {
        if (signal.aborted) throw error;
        throw new EngineError('Google is unreachable', 'network', true, null, { cause: error });
      }
      if (response.status === 429) {
        throw new EngineError('Google limits requests', 'rate-limit', true, retryAfter(response));
      }
      if (response.status >= 500) {
        throw new EngineError(`Google answered ${response.status}`, 'network', true);
      }
      if (!response.ok) {
        throw new EngineError(`Google answered ${response.status}`, 'rejected', false);
      }
      let parsed: Map<number, string | null>;
      try {
        parsed = parseResponse(await response.text(), to.split('-')[0] ?? to);
      } catch (error) {
        if (signal.aborted) throw error;
        throw new EngineError('Unexpected Google response', 'bad-response', true, null, {
          cause: error,
        });
      }
      const results = new Map<string, string | null>();
      items.forEach((item, at) => results.set(item.id, parsed.get(at) ?? null));
      return results;
    },
  };
}
