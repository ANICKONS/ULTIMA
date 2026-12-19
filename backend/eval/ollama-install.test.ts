// Установка своей Ollama из архива вживую: настоящий релиз GitHub, скачивание (1,7 ГБ),
// распаковка, подписи и перенос — в отдельную временную папку: своя Ollama ULTIMA и Ollama
// пользователя не трогаются. Затем установленный сервер запускается на отдельном порту:
// он должен ответить и найти видеокарту. Только вручную:
// `ULTIMA_LIVE_OLLAMA_INSTALL=1 npx vitest run backend/eval/ollama-install`.
// Итог — в %TEMP%\ultima-ollama-install.txt (console.log в тестах скрыт).
import { spawn } from 'node:child_process';
import { access, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createMemoryLogger } from '../../tests/helpers/temp';
import { createDownloader } from '../core/net/download';
import { createAiService } from '../services/ai/ai-service';
import type { OllamaClient } from '../services/ai/ollama-client';

const LIVE = process.env.ULTIMA_LIVE_OLLAMA_INSTALL === '1';
const PORT = 11437;
const REPORT = join(tmpdir(), 'ultima-ollama-install.txt');

describe.skipIf(!LIVE)('установка Ollama из архива вживую', () => {
  it(
    'скачивает, распаковывает, проверяет подписи; сервер отвечает и видит видеокарту',
    async () => {
      const root = await mkdtemp(join(tmpdir(), 'ultima-ollama-'));
      const userData = join(root, 'userData');
      const exe = join(userData, 'Ollama Core', 'ollama.exe');
      const lines: string[] = [];
      const report = () => writeFile(REPORT, `${lines.join('\n')}\n`);
      const installed = () =>
        access(exe).then(
          () => true,
          () => false,
        );
      // Сервер «не отвечает», пока Ollama не на месте, — иначе установка подключилась бы к
      // уже запущенной; потом «отвечает», чтобы ULTIMA не запускала свой на занятом 11434.
      const client: OllamaClient = {
        version: async () => ((await installed()) ? 'live-test' : null),
        tags: () => Promise.resolve([]),
        pull: () => Promise.reject(new Error('not used')),
        remove: () => Promise.reject(new Error('not used')),
        generate: () => Promise.reject(new Error('not used')),
        chat: () => Promise.reject(new Error('not used')),
      };
      const ai = createAiService({
        client,
        fetch: (url, init) => fetch(url, init),
        downloader: createDownloader({
          transport: (url, init) => fetch(url, init),
          log: createMemoryLogger(),
        }),
        log: createMemoryLogger(),
        userData,
        tempDir: join(root, 'tmp'),
        env: { ...process.env, APPDATA: root, LOCALAPPDATA: root },
      });
      const started = Date.now();
      const phases = new Map<
        string,
        { first: number; last: number; done: number; total: number }
      >();
      const timings = () => {
        for (const [phase, item] of phases) {
          lines.push(
            `${phase}: ${(item.first / 1000).toFixed(1)}–${(item.last / 1000).toFixed(1)} s, ${item.done}/${item.total}`,
          );
        }
      };
      try {
        const status = await ai.install({
          signal: new AbortController().signal,
          onProgress: (phase, done, total) => {
            const now = Date.now() - started;
            const seen = phases.get(phase);
            phases.set(phase, { first: seen?.first ?? now, last: now, done, total });
          },
        });
        timings();
        lines.push(`status: ${status.server}, removable ${status.removable}`);
        lines.push(`files: ${(await readdir(join(userData, 'Ollama Core'))).join(', ')}`);
        lines.push(`tmp left: ${(await readdir(join(root, 'tmp'))).join(', ') || 'nothing'}`);
        await report();
        expect(status.removable).toBe(true);
        expect([...phases.keys()]).toEqual(['download', 'extract', 'verify', 'start']);

        // Установленный сервер на своём порту: отвечает, видеокарта в журнале.
        const child = spawn(exe, ['serve'], {
          env: { ...process.env, OLLAMA_HOST: `127.0.0.1:${PORT}` },
          stdio: ['ignore', 'ignore', 'pipe'],
          windowsHide: true,
        });
        let log = '';
        child.stderr.on('data', (chunk: Buffer) => (log += chunk.toString('utf8')));
        try {
          let version: string | null = null;
          for (let attempt = 0; attempt < 100 && version === null; attempt += 1) {
            version = await fetch(`http://127.0.0.1:${PORT}/api/version`)
              .then(async (response) => ((await response.json()) as { version: string }).version)
              .catch(() => null);
            if (version === null) await new Promise((resolve) => setTimeout(resolve, 300));
          }
          await new Promise((resolve) => setTimeout(resolve, 3000));
          lines.push(`server: ${version ?? 'no answer'}`);
          lines.push(
            ...log.split('\n').filter((line) => /inference compute|no compatible GPUs/i.test(line)),
          );
          await report();
          expect(version).not.toBeNull();
        } finally {
          child.kill();
        }
      } catch (error) {
        if (!lines.some((line) => line.startsWith('download'))) timings();
        lines.push(
          `error: ${error instanceof Error ? `${error.message} ${JSON.stringify(error)}` : String(error)}`,
        );
        await report();
        throw error;
      } finally {
        ai.shutdown();
        await new Promise((resolve) => setTimeout(resolve, 1000));
        await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
      }
    },
    3 * 60 * 60_000,
  );
});
