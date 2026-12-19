import { execFileSync } from 'node:child_process';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMemoryLogger, createTempDir } from '../../../tests/helpers/temp';
import { buildZip } from '../../../tests/helpers/zip';
import type { DownloadRequest } from '../../core/net/download';
import { createAiService, ownServerEnv } from './ai-service';
import type { Fetch, OllamaClient } from './ollama-client';

const PACKAGE = 'ollama-windows-amd64.zip';
const PACKAGE_URL = `https://github.com/ollama/ollama/releases/download/v0.40.24/${PACKAGE}`;
const DIGEST = 'a'.repeat(64);

/** Ollama не отвечает и не установлена. */
const offlineClient: OllamaClient = {
  version: () => Promise.resolve(null),
  tags: () => Promise.reject(new Error('offline')),
  pull: () => Promise.reject(new Error('offline')),
  remove: () => Promise.reject(new Error('offline')),
  generate: () => Promise.reject(new Error('offline')),
  chat: () => Promise.reject(new Error('offline')),
};

const release =
  (asset: Record<string, unknown>, name = PACKAGE): Fetch =>
  () =>
    Promise.resolve(
      Response.json({ tag_name: 'v0.40.24', assets: [{ name, size: 10, ...asset }] }),
    );

const operation = () => ({ signal: new AbortController().signal, onProgress: () => undefined });

const verifiable = { digest: `sha256:${DIGEST}`, browser_download_url: PACKAGE_URL };

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

describe('сервис локального ИИ', () => {
  let temp: Awaited<ReturnType<typeof createTempDir>>;
  let downloads: DownloadRequest[];
  /** Что «скачивается»: по умолчанию не архив. */
  let payload: Buffer;

  beforeEach(async () => {
    temp = await createTempDir();
    downloads = [];
    payload = Buffer.from('not a zip');
  });
  afterEach(() => temp.cleanup());

  /** Сервис без своей Ollama: APPDATA и LOCALAPPDATA — во временной папке. */
  const service = (fetch: Fetch) =>
    createAiService({
      client: offlineClient,
      fetch,
      downloader: {
        download: async (request) => {
          downloads.push(request);
          await writeFile(request.destination, payload);
          request.onProgress?.(request.sizeBytes, request.sizeBytes);
        },
      },
      log: createMemoryLogger(),
      userData: temp.dir,
      tempDir: temp.dir,
      env: { ...process.env, APPDATA: temp.dir, LOCALAPPDATA: temp.dir },
    });

  it('свой сервер: наши настройки и скачивание моделей без HTTP/2', () => {
    const env = ownServerEnv({ PATH: 'x' }, 16 * 1024 ** 3);
    expect(env).toMatchObject({
      PATH: 'x',
      OLLAMA_HOST: '127.0.0.1:11434',
      OLLAMA_FLASH_ATTENTION: '1',
      OLLAMA_KV_CACHE_TYPE: 'q8_0',
      OLLAMA_NUM_PARALLEL: '4',
      GODEBUG: 'http2client=0',
    });
    // Свой GODEBUG пользователя не теряется.
    expect(ownServerEnv({ GODEBUG: 'netdns=go' }, null).GODEBUG).toBe('netdns=go,http2client=0');
  });

  it('Ollama нет — запуск отвечает no-ollama, выключать нечего', async () => {
    const ai = service(release({}));
    await expect(ai.start()).rejects.toMatchObject({
      code: 'NOT_FOUND',
      details: { reason: 'no-ollama' },
    });
    expect(() => ai.shutdown()).not.toThrow();
  });

  it('архив не с GitHub Ollama, без SHA-256 или только установщик — не скачивается', async () => {
    const foreign = service(
      release({
        digest: `sha256:${DIGEST}`,
        browser_download_url: `https://evil.example/${PACKAGE}`,
      }),
    );
    await expect(foreign.install(operation())).rejects.toMatchObject({ code: 'INTEGRITY' });
    const unsigned = service(release({ browser_download_url: PACKAGE_URL }));
    await expect(unsigned.install(operation())).rejects.toMatchObject({ code: 'INTEGRITY' });
    // Установщик ставит приложение в трее с окном и автозагрузкой: его ULTIMA не берёт.
    const setup = service(
      release(
        {
          digest: `sha256:${DIGEST}`,
          browser_download_url:
            'https://github.com/ollama/ollama/releases/download/v0.40.24/OllamaSetup.exe',
        },
        'OllamaSetup.exe',
      ),
    );
    await expect(setup.install(operation())).rejects.toMatchObject({ code: 'INTEGRITY' });
    expect(downloads).toEqual([]);
  });

  it.skipIf(process.platform !== 'win32')(
    'распакованная Ollama без подписи не ставится и ничего не оставляет',
    async () => {
      payload = buildZip([
        { name: 'ollama.exe', data: 'MZ fake' },
        { name: 'lib/ollama/ggml-base.dll', data: 'fake' },
      ]);
      const phases: { phase: string; done: number; total: number }[] = [];
      const ai = service(release(verifiable));
      await expect(
        ai.install({
          signal: new AbortController().signal,
          onProgress: (phase, done, total) => phases.push({ phase, done, total }),
        }),
      ).rejects.toMatchObject({ code: 'INTEGRITY' });
      expect(downloads).toHaveLength(1);
      expect(downloads[0]).toMatchObject({ url: PACKAGE_URL, sha256: DIGEST, sizeBytes: 10 });
      // Полоса: скачивание и распаковка — с байтами до конца, проверка — без байтов (бежит).
      expect([...new Set(phases.map((item) => item.phase))]).toEqual([
        'download',
        'extract',
        'verify',
      ]);
      expect(phases.filter((item) => item.phase === 'extract').at(-1)).toEqual({
        phase: 'extract',
        done: 10,
        total: 10,
      });
      expect(phases.find((item) => item.phase === 'verify')?.total).toBe(0);
      expect(await exists(join(temp.dir, 'Ollama Core', 'ollama.exe'))).toBe(false);
      expect(await exists(join(temp.dir, 'ollama-core'))).toBe(false);
      expect(await exists(join(temp.dir, PACKAGE))).toBe(false);
    },
    60_000,
  );

  it('своя Ollama из архива удаляется вместе с папкой', async () => {
    const own = join(temp.dir, 'Ollama Core');
    await mkdir(join(own, 'lib', 'ollama'), { recursive: true });
    await writeFile(join(own, 'ollama.exe'), '');
    await writeFile(join(own, 'lib', 'ollama', 'ggml-base.dll'), '');
    const ai = service(release({}));
    await expect(ai.status()).resolves.toMatchObject({ server: 'stopped', removable: true });
    await expect(ai.uninstall({ models: false })).resolves.toMatchObject({
      server: 'missing',
      removable: false,
    });
    expect(await exists(own)).toBe(false);
  }, 60_000);

  it('Ollama, которую поставил пользователь, ULTIMA не удаляет', async () => {
    // Официальная установка в Programs/Ollama, с деинсталлятором, но не в папке ULTIMA.
    const foreign = join(temp.dir, 'Programs', 'Ollama');
    await mkdir(foreign, { recursive: true });
    await writeFile(join(foreign, 'ollama.exe'), '');
    await writeFile(join(foreign, 'unins000.exe'), '');
    const ai = service(release({}));
    await expect(ai.uninstall({ models: true })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      details: { reason: 'not-own' },
    });
    await expect(access(join(foreign, 'ollama.exe'))).resolves.toBeUndefined();
  });

  it.skipIf(process.platform !== 'win32')(
    'ярлык автозагрузки убирается, только если ведёт в свою Ollama',
    async () => {
      const startup = join(temp.dir, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
      const link = join(startup, 'Ollama.lnk');
      await mkdir(startup, { recursive: true });
      const shortcut = async (dir: string) => {
        await mkdir(dir, { recursive: true });
        await writeFile(join(dir, 'ollama app.exe'), '');
        execFileSync(
          'powershell.exe',
          [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            '$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:ULTIMA_LINK); $s.TargetPath = $env:ULTIMA_TARGET; $s.Save()',
          ],
          {
            env: { ...process.env, ULTIMA_LINK: link, ULTIMA_TARGET: join(dir, 'ollama app.exe') },
            windowsHide: true,
          },
        );
      };
      // Ollama пользователя: её автозагрузка остаётся.
      await shortcut(join(temp.dir, 'Programs', 'Ollama'));
      await service(release({})).status();
      expect(await exists(link)).toBe(true);
      // Своя Ollama из установщика: окно в трее при входе в Windows больше не появится.
      await shortcut(join(temp.dir, 'Ollama Core'));
      await service(release({})).status();
      expect(await exists(link)).toBe(false);
    },
    60_000,
  );
});
