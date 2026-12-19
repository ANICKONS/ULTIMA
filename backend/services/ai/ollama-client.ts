// HTTP-клиент Ollama (127.0.0.1:11434). Транспорт — net.fetch из main: системный прокси на
// локальный адрес не влияет, но так тот же путь, что у остальных запросов.
import { AppError } from '../../core/errors';

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export const OLLAMA_URL = 'http://127.0.0.1:11434';

/**
 * Слотов у Ollama, которую запускает ULTIMA (`OLLAMA_NUM_PARALLEL`), и запросов сразу у
 * движка. Без настройки Ollama отвечает на один запрос за раз. Замер (декабрь 2026, RTX 5070
 * Ti, Hy-MT3 7B Q8, 60 строк описаний): 1 слот — 845 мс на строку, 2 — 476, 4 — 361, 6 —
 * 339; chrF++ тот же. Каждый слот — ещё контекст в видеопамяти: на картах меньше 8 ГБ — 2.
 */
export const OLLAMA_SLOTS = 4;
const SMALL_GPU = 8 * 1024 ** 3;

export function ollamaSlots(vramBytes: number | null): number {
  return vramBytes !== null && vramBytes >= SMALL_GPU ? OLLAMA_SLOTS : 2;
}

export interface OllamaModelInfo {
  name: string;
  sizeBytes: number;
}

export interface OllamaClient {
  /** Версия сервера; `null` — не отвечает. */
  version(): Promise<string | null>;
  tags(): Promise<OllamaModelInfo[]>;
  /** Скачать модель; прогресс — байты всех слоёв вместе. */
  pull(
    name: string,
    onProgress: (done: number, total: number) => void,
    signal: AbortSignal,
  ): Promise<void>;
  remove(name: string): Promise<void>;
  /** Сырой запрос: подсказка уже в шаблоне модели. */
  generate(request: {
    model: string;
    prompt: string;
    options: Record<string, number>;
    signal: AbortSignal;
  }): Promise<string>;
  chat(request: {
    model: string;
    messages: readonly { role: 'system' | 'user' | 'assistant'; content: string }[];
    options: Record<string, number>;
    signal: AbortSignal;
  }): Promise<string>;
}

/** Ответ Ollama с ошибкой: статус и текст `error`. */
export class OllamaError extends Error {
  override readonly name = 'OllamaError';
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const KEEP_ALIVE = '10m';

async function readError(response: Response): Promise<OllamaError> {
  let message = `Ollama answered ${response.status}`;
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === 'string') message = body.error;
  } catch {
    // тело без JSON — остаётся код ответа
  }
  return new OllamaError(response.status, message);
}

export function createOllamaClient(options: { fetch: Fetch; baseUrl?: string }): OllamaClient {
  const base = options.baseUrl ?? OLLAMA_URL;
  const request = async (path: string, init: RequestInit = {}): Promise<Response> => {
    const response = await options.fetch(`${base}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    });
    if (!response.ok) throw await readError(response);
    return response;
  };
  const json = async (path: string, init: RequestInit = {}): Promise<unknown> =>
    (await request(path, init)).json();

  return {
    async version() {
      try {
        const body = (await json('/api/version', { signal: AbortSignal.timeout(2000) })) as {
          version?: unknown;
        };
        return typeof body.version === 'string' ? body.version : '';
      } catch {
        return null;
      }
    },

    async tags() {
      const body = (await json('/api/tags', { signal: AbortSignal.timeout(10_000) })) as {
        models?: { name?: unknown; size?: unknown }[];
      };
      return (body.models ?? [])
        .filter((model): model is { name: string; size: number } => typeof model.name === 'string')
        .map((model) => ({
          name: model.name,
          sizeBytes: typeof model.size === 'number' ? model.size : 0,
        }));
    },

    async pull(name, onProgress, signal) {
      const response = await options.fetch(`${base}/api/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: name, stream: true }),
        signal,
      });
      if (!response.ok || response.body === null) throw await readError(response);
      // Строки NDJSON: у каждого слоя свой digest, total и completed.
      const layers = new Map<string, { done: number; total: number }>();
      const decoder = new TextDecoder();
      let buffer = '';
      let success = false;
      const reader = response.body.getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let at: number;
        while ((at = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, at).trim();
          buffer = buffer.slice(at + 1);
          if (line === '') continue;
          const event = JSON.parse(line) as {
            status?: string;
            digest?: string;
            total?: number;
            completed?: number;
            error?: string;
          };
          if (typeof event.error === 'string') throw new OllamaError(500, event.error);
          if (event.status === 'success') success = true;
          if (typeof event.digest === 'string' && typeof event.total === 'number') {
            layers.set(event.digest, { done: event.completed ?? 0, total: event.total });
            let doneSum = 0;
            let totalSum = 0;
            for (const layer of layers.values()) {
              doneSum += layer.done;
              totalSum += layer.total;
            }
            onProgress(doneSum, totalSum);
          }
        }
      }
      if (!success) throw new OllamaError(500, 'Pull ended without success');
    },

    async remove(name) {
      // Ollama отвечает 200 без тела: JSON здесь не разбирается.
      const response = await request('/api/delete', {
        method: 'DELETE',
        body: JSON.stringify({ model: name }),
      });
      await response.text();
    },

    async generate(request) {
      const body = (await json('/api/generate', {
        method: 'POST',
        body: JSON.stringify({
          model: request.model,
          prompt: request.prompt,
          raw: true,
          stream: false,
          keep_alive: KEEP_ALIVE,
          options: request.options,
        }),
        signal: request.signal,
      })) as { response?: unknown };
      if (typeof body.response !== 'string') {
        throw new AppError('INTERNAL', 'Ollama returned no text');
      }
      return body.response;
    },

    async chat(request) {
      const body = (await json('/api/chat', {
        method: 'POST',
        body: JSON.stringify({
          model: request.model,
          messages: request.messages,
          stream: false,
          think: false,
          keep_alive: KEEP_ALIVE,
          options: request.options,
        }),
        signal: request.signal,
      })) as { message?: { content?: unknown } };
      const content = body.message?.content;
      if (typeof content !== 'string') throw new AppError('INTERNAL', 'Ollama returned no text');
      return content;
    },
  };
}
