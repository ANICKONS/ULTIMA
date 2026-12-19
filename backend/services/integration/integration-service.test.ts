import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, mergeSettings, SettingsSchema, type Settings } from '@shared/settings';
import { createMemoryLogger } from '../../../tests/helpers/temp';
import type { GameModule, RuntimeRequirement } from '../../games/contract';
import { createGameRegistry } from '../../games/registry';
import type { SettingsStore } from '../settings/settings-store';
import type { ToolManager, ToolPackage, ToolStatus } from '../tools/tool-manager';
import { createIntegrationService } from './integration-service';

const TOOL: ToolPackage = {
  id: 'divine',
  name: 'Divine',
  version: '1.0.0',
  sources: ['https://example.com/divine.zip'],
  sha256: 'a'.repeat(64),
  sizeBytes: 10,
  archive: null,
  entry: 'Divine.exe',
};

function game(overrides: Partial<GameModule> = {}): GameModule {
  return {
    folder: 'BG3',
    descriptor: {
      id: 'bg3',
      name: 'BG3',
      developer: 'Larian',
      steamAppId: 1086940,
      sourceExtensions: ['.pak'],
      features: {
        modpacks: true,
        dictionary: true,
        classifier: false,
        customStrings: false,
        install: true,
        autoTranslate: true,
        modUuid: true,
        xmlExchange: true,
        sampleMod: false,
      },
      tools: [
        {
          id: 'divine',
          name: 'Divine',
          kind: 'tool',
          version: '1.0.0',
          sizeBytes: 10,
          requiredFor: 'open',
        },
        {
          id: 'dotnet8',
          name: '.NET 8',
          kind: 'runtime',
          version: '8.0',
          sizeBytes: 0,
          requiredFor: 'open',
        },
      ],
      components: [],
      packModes: [],
    },
    packages: [TOOL],
    components: [],
    runtimes: [
      {
        id: 'dotnet8',
        check: () => Promise.resolve({ state: 'installed', installedVersion: '8.0.1' }),
      },
    ],
    validateGamePath: (path) => Promise.resolve(path.endsWith('Baldurs Gate 3')),
    ...overrides,
  };
}

function setup(
  options: {
    tool?: ToolStatus['state'];
    steamPath?: string | null;
    runtime?: RuntimeRequirement;
  } = {},
) {
  let settings: Settings = DEFAULT_SETTINGS;
  const store: SettingsStore = {
    get: () => settings,
    update: (patch) => {
      settings = SettingsSchema.parse(mergeSettings(settings, patch));
      return Promise.resolve(settings);
    },
    subscribe: () => () => undefined,
  };
  let toolState: ToolStatus['state'] = options.tool ?? 'missing';
  const tools: ToolManager = {
    status: () =>
      Promise.resolve({
        state: toolState,
        installedVersion: toolState === 'missing' ? null : '1.0.0',
        entryPath: null,
      }),
    install: () => {
      toolState = 'installed';
      return Promise.resolve({ state: 'installed', installedVersion: '1.0.0', entryPath: 'x' });
    },
    resolve: () => Promise.resolve('x'),
    remove: () => {
      toolState = 'missing';
      return Promise.resolve();
    },
  };
  const bg3 = options.runtime === undefined ? game() : game({ runtimes: [options.runtime] });
  const mysummercar = {
    ...game(),
    folder: 'MSC',
    descriptor: { ...game().descriptor, id: 'mysummercar' as const },
  };
  const service = createIntegrationService({
    games: createGameRegistry([bg3, mysummercar]),
    settings: store,
    tools,
    steam: {
      findRoots: () => Promise.resolve([]),
      findApp: () =>
        Promise.resolve(
          options.steamPath == null
            ? null
            : { appId: 1086940, name: 'BG3', path: options.steamPath, library: 'D:\\Steam' },
        ),
    },
    components: {
      backupsDir: 'C:\\nowhere',
      dirs: { documents: 'C:\\docs', home: 'C:\\home' },
      isRunning: () => Promise.resolve(false),
    },
    log: createMemoryLogger(),
  });
  return { service, settings: () => settings };
}

describe('IntegrationService', () => {
  it('без обязательного инструмента моды открывать нельзя', async () => {
    const { service } = setup({ tool: 'missing' });
    const status = await service.status('bg3');
    expect(status.canOpen).toBe(false);
    expect(status.tools.map((tool) => [tool.id, tool.state])).toEqual([
      ['divine', 'missing'],
      ['dotnet8', 'installed'],
    ]);
  });

  it('устаревший инструмент не блокирует работу', async () => {
    const { service } = setup({ tool: 'update' });
    expect((await service.status('bg3')).canOpen).toBe(true);
  });

  it('установка инструмента возвращает новый статус', async () => {
    const { service } = setup({ tool: 'missing' });
    const status = await service.installTool('bg3', 'divine', {
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });
    expect(status.canOpen).toBe(true);
  });

  it('среду (.NET) ставит пользователь: NOT_SUPPORTED', async () => {
    const { service } = setup();
    await expect(
      service.installTool('bg3', 'dotnet8', {
        signal: new AbortController().signal,
        onProgress: () => undefined,
      }),
    ).rejects.toMatchObject({ code: 'NOT_SUPPORTED' });
  });

  it('среду с установщиком (winget) ставит сам сервис, прогресс — этап install', async () => {
    let dotnet: 'installed' | 'missing' = 'missing';
    const install = vi.fn(() => {
      dotnet = 'installed';
      return Promise.resolve();
    });
    const { service } = setup({
      runtime: {
        id: 'dotnet8',
        check: () =>
          Promise.resolve({
            state: dotnet,
            installedVersion: dotnet === 'installed' ? '8.0.34' : null,
          }),
        install,
      },
    });
    const phases: string[] = [];
    const status = await service.installTool('bg3', 'dotnet8', {
      signal: new AbortController().signal,
      onProgress: (progress) => phases.push(progress.phase),
    });
    expect(install).toHaveBeenCalledOnce();
    expect(phases).toEqual(['install']);
    expect(status.tools.find((tool) => tool.id === 'dotnet8')?.state).toBe('installed');
  });

  it('папка из Steam сохраняется как найденная автоматически', async () => {
    const { service, settings } = setup({
      steamPath: 'D:\\Steam\\steamapps\\common\\Baldurs Gate 3',
    });
    const status = await service.detectGamePath('bg3');
    expect(status.gamePath).toEqual({
      path: 'D:\\Steam\\steamapps\\common\\Baldurs Gate 3',
      source: 'auto',
      valid: true,
    });
    expect(settings().games.bg3.gamePathSource).toBe('auto');
    expect(settings().games.mysummercar.gamePath).toBeNull();
  });

  it('игры нет в Steam — NOT_FOUND, настройки не меняются', async () => {
    const { service, settings } = setup({ steamPath: null });
    await expect(service.detectGamePath('bg3')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(settings().games.bg3.gamePath).toBeNull();
  });

  it('чужая папка отклоняется', async () => {
    const { service } = setup();
    await expect(service.setGamePath('bg3', 'C:\\Windows')).rejects.toMatchObject({
      code: 'GAME_PATH_INVALID',
    });
  });
});
