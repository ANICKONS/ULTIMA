import { describe, expect, it } from 'vitest';
import { createOllamaClient, OllamaError, type Fetch } from './ollama-client';

/** Поток NDJSON, нарезанный на куски по `chunk` символов (строки рвутся посередине). */
function ndjson(events: readonly object[], chunk = 17): Response {
  const text = events.map((event) => `${JSON.stringify(event)}\n`).join('');
  const bytes = new TextEncoder().encode(text);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let at = 0; at < bytes.length; at += chunk)
        controller.enqueue(bytes.slice(at, at + chunk));
      controller.close();
    },
  });
  return new Response(stream);
}

function stub(respond: (url: string, init: RequestInit) => Response): Fetch & {
  calls: { url: string; body: unknown }[];
} {
  const calls: { url: string; body: unknown }[] = [];
  const fetch: Fetch = (url, init) => {
    calls.push({ url, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined });
    return Promise.resolve(respond(url, init));
  };
  return Object.assign(fetch, { calls });
}

const signal = () => new AbortController().signal;

describe('клиент Ollama', () => {
  it('скачивание: прогресс — сумма слоёв, строки NDJSON собираются из кусков', async () => {
    const fetch = stub(() =>
      ndjson([
        { status: 'pulling manifest' },
        { status: 'pulling a', digest: 'sha256:a', total: 1000, completed: 0 },
        { status: 'pulling a', digest: 'sha256:a', total: 1000, completed: 600 },
        { status: 'pulling b', digest: 'sha256:b', total: 200, completed: 200 },
        { status: 'pulling a', digest: 'sha256:a', total: 1000, completed: 1000 },
        { status: 'verifying sha256 digest' },
        { status: 'success' },
      ]),
    );
    const progress: [number, number][] = [];
    await createOllamaClient({ fetch }).pull(
      'hf.co/tencent/Hy-MT3-7B-GGUF:Q8_0',
      (done, total) => progress.push([done, total]),
      signal(),
    );
    expect(progress).toEqual([
      [0, 1000],
      [600, 1000],
      [800, 1200],
      [1200, 1200],
    ]);
    expect(fetch.calls[0]).toMatchObject({
      url: 'http://127.0.0.1:11434/api/pull',
      body: { model: 'hf.co/tencent/Hy-MT3-7B-GGUF:Q8_0', stream: true },
    });
  });

  it('скачивание: ошибка в потоке и поток без success — OllamaError', async () => {
    const failing = createOllamaClient({
      fetch: stub(() => ndjson([{ status: 'pulling manifest' }, { error: 'file does not exist' }])),
    });
    await expect(failing.pull('x', () => undefined, signal())).rejects.toThrow(
      'file does not exist',
    );
    const cut = createOllamaClient({
      fetch: stub(() => ndjson([{ status: 'pulling a', digest: 'a', total: 5, completed: 1 }])),
    });
    await expect(cut.pull('x', () => undefined, signal())).rejects.toBeInstanceOf(OllamaError);
  });

  it('версия: сервер не отвечает — null; модели: имена и размеры', async () => {
    const offline = createOllamaClient({ fetch: () => Promise.reject(new TypeError('refused')) });
    expect(await offline.version()).toBeNull();
    const client = createOllamaClient({
      fetch: stub((url) =>
        url.endsWith('/api/version')
          ? Response.json({ version: '0.40.22' })
          : Response.json({ models: [{ name: 'gemma4:12b-it-qat', size: 7 }, { size: 1 }] }),
      ),
    });
    expect(await client.version()).toBe('0.40.22');
    expect(await client.tags()).toEqual([{ name: 'gemma4:12b-it-qat', sizeBytes: 7 }]);
  });

  it('удаление: ответ 200 без тела — успех; ошибка — текст из ответа', async () => {
    // Так отвечает настоящая Ollama; разбор JSON здесь ронял удаление Ollama вместе с моделями.
    const fetch = stub(() => new Response(null, { status: 200 }));
    await expect(
      createOllamaClient({ fetch }).remove('gemma4:12b-it-qat'),
    ).resolves.toBeUndefined();
    expect(fetch.calls[0]).toMatchObject({
      url: 'http://127.0.0.1:11434/api/delete',
      body: { model: 'gemma4:12b-it-qat' },
    });
    const missing = createOllamaClient({
      fetch: stub(() => Response.json({ error: "model 'x' not found" }, { status: 404 })),
    });
    await expect(missing.remove('x')).rejects.toThrow("model 'x' not found");
  });

  it('generate — сырой запрос без шаблона Ollama; ошибка — текст из ответа', async () => {
    const fetch = stub(() => Response.json({ response: 'Привет' }));
    const text = await createOllamaClient({ fetch }).generate({
      model: 'm',
      prompt: 'p',
      options: { temperature: 0.2 },
      signal: signal(),
    });
    expect(text).toBe('Привет');
    expect(fetch.calls[0]?.body).toMatchObject({ raw: true, stream: false, prompt: 'p' });
    const missing = createOllamaClient({
      fetch: stub(() => Response.json({ error: "model 'm' not found" }, { status: 404 })),
    });
    await expect(
      missing.generate({ model: 'm', prompt: 'p', options: {}, signal: signal() }),
    ).rejects.toMatchObject({ status: 404, message: "model 'm' not found" });
  });
});
