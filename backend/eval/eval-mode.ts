// Прогон эталонного набора из настоящего приложения (`npm run eval`): те же словарь, ключи
// облачных моделей и Ollama, что у редактора, но без окна. Только в разработке. Отчёт —
// `<userData>/eval/eval-<время>.md` и `.json`, последний ещё и `latest.md`.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { findCatalogModel } from '@shared/ai';
import {
  CloudProviderIdSchema,
  cloudModel,
  cloudProvider,
  type CloudProviderId,
} from '@shared/cloud';
import type { GameId } from '@shared/games';
import { AppError } from '../core/errors';
import type { Logger } from '../core/log-types';
import type { GameRegistry } from '../games/registry';
import type { AiService } from '../services/ai/ai-service';
import type { OllamaClient } from '../services/ai/ollama-client';
import type { CloudService } from '../services/cloud/cloud-service';
import type { DictionaryService } from '../services/dictionary/dictionary-service';
import type { SettingsStore } from '../services/settings/settings-store';
import { createOllamaEngine } from '../translation/engines/ollama';
import type { TranslationEngine } from '../translation/types';
import { buildEvalSet } from './eval-set';
import { formatReport, runEval, type EvalEngine } from './run-eval';

export type EngineSpec =
  | { kind: 'google' }
  | { kind: 'ollama'; model: string }
  | { kind: 'cloud'; provider: CloudProviderId; model: string | null };

/**
 * Движки через пробел: `google`, `ollama:<модель>`, `cloud:<сервис>[:<модель>]`. Пусто или `1` —
 * все доступные: Google, скачанные модели Ollama и облачная модель из настроек.
 */
export function parseEngineSpecs(value: string): EngineSpec[] | null {
  const words = value.split(/\s+/).filter((word) => word !== '' && word !== '1');
  if (words.length === 0) return null;
  return words.map((word): EngineSpec => {
    if (word === 'google') return { kind: 'google' };
    if (word.startsWith('ollama:')) return { kind: 'ollama', model: word.slice('ollama:'.length) };
    if (word.startsWith('cloud:')) {
      const [provider = '', ...model] = word.slice('cloud:'.length).split(':');
      const parsed = CloudProviderIdSchema.safeParse(provider);
      if (!parsed.success) throw new AppError('VALIDATION', `Unknown cloud service: ${provider}`);
      return {
        kind: 'cloud',
        provider: parsed.data,
        model: model.length > 0 ? model.join(':') : null,
      };
    }
    throw new AppError('VALIDATION', `Unknown engine: ${word}`);
  });
}

export async function runEvalMode(deps: {
  spec: string;
  /** Обрезать набор (быстрая проба); `null` — весь. */
  limit: number | null;
  outputDir: string;
  games: GameRegistry;
  dictionary: Pick<DictionaryService, 'glossaryFor' | 'officialTexts'>;
  ai: Pick<AiService, 'status' | 'start'>;
  ollama: OllamaClient;
  cloud: Pick<CloudService, 'status' | 'engine'>;
  settings: Pick<SettingsStore, 'get'>;
  google: TranslationEngine;
  log: Logger;
}): Promise<string> {
  const gameId: GameId = 'bg3';
  const target = 'ru';
  const profile = deps.games.get(gameId).translation;
  if (profile === undefined) throw new AppError('NOT_SUPPORTED', 'No translation profile');

  const glossary = await deps.dictionary.glossaryFor(gameId, target, new AbortController().signal);
  const texts = await deps.dictionary.officialTexts(gameId, target);
  if (glossary === null || texts.length === 0) {
    throw new AppError('NOT_FOUND', 'Official dictionary is not built: open the game folder first');
  }
  const all = buildEvalSet(texts, { exact: (text) => glossary.exact(text) });
  const items = deps.limit === null ? all : all.slice(0, deps.limit);

  let specs = parseEngineSpecs(deps.spec);
  if (specs === null) {
    const status = await deps.ai.status().catch(() => null);
    const installed =
      status?.server === 'running'
        ? status.installed
        : ((await deps.ai.start().catch(() => null))?.installed ?? []);
    const { provider, customUrl } = deps.settings.get().translation.cloud;
    const cloud = await deps.cloud.status();
    const ready =
      (provider !== 'custom' || customUrl !== '') &&
      (!cloudProvider(provider).keyRequired ||
        cloud.providers.some((item) => item.id === provider && item.hasKey));
    specs = [
      { kind: 'google' },
      ...installed.map((item): EngineSpec => ({ kind: 'ollama', model: item.name })),
      ...(ready ? [{ kind: 'cloud', provider, model: null } as const] : []),
    ];
  } else if (specs.some((spec) => spec.kind === 'ollama')) {
    const status = await deps.ai.status();
    if (status.server !== 'running') await deps.ai.start();
  }

  const engines: EvalEngine[] = [];
  for (const spec of specs) {
    if (spec.kind === 'google') {
      engines.push({ name: 'Google Переводчик', engine: deps.google });
    } else if (spec.kind === 'ollama') {
      const catalog = findCatalogModel(spec.model);
      engines.push({
        name: catalog?.name ?? spec.model,
        engine: createOllamaEngine({
          client: deps.ollama,
          model: spec.model,
          prompt: catalog?.prompt ?? 'instruct',
        }),
      });
    } else {
      const model =
        spec.model ?? cloudModel(deps.settings.get().translation.cloud.models, spec.provider);
      engines.push({
        name: `${cloudProvider(spec.provider).name} · ${model}`,
        engine: await deps.cloud.engine(spec.provider, model),
      });
    }
  }
  deps.log.info('eval: start', { lines: items.length, engines: engines.map((item) => item.name) });

  const when = new Date();
  const scores = await runEval({ items, engines, profile, glossary, target, log: deps.log });
  const report = formatReport({ scores, items, when, game: "Baldur's Gate 3" });
  await mkdir(deps.outputDir, { recursive: true });
  const stamp = when.toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const file = join(deps.outputDir, `eval-${stamp}.md`);
  await writeFile(file, report, 'utf8');
  await writeFile(join(deps.outputDir, 'latest.md'), report, 'utf8');
  await writeFile(
    join(deps.outputDir, `eval-${stamp}.json`),
    JSON.stringify({ when: when.toISOString(), items: items.length, scores }, null, 1),
    'utf8',
  );
  return file;
}
