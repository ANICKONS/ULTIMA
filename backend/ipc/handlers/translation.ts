import { canAutoTranslate } from '@shared/account';
import { AppError } from '../../core/errors';
import type { Logger } from '../../core/log-types';
import type { OperationRegistry } from '../../core/operations';
import type { GameRegistry } from '../../games/registry';
import type { AccountService } from '../../services/account/account-service';
import type { AiService } from '../../services/ai/ai-service';
import type { CloudService } from '../../services/cloud/cloud-service';
import type { DictionaryService } from '../../services/dictionary/dictionary-service';
import type { ProjectService } from '../../services/projects/project-service';
import type { OllamaClient } from '../../services/ai/ollama-client';
import { createEngineResolver } from '../../translation/engine-resolver';
import { createPauseGate, runTranslationJob, type PauseGate } from '../../translation/service';
import type { TranslationEngine } from '../../translation/types';
import type { EventPublisher } from '../events';
import type { IpcRouter } from '../router';

export interface TranslationHandlerDeps {
  games: GameRegistry;
  operations: OperationRegistry;
  events: EventPublisher;
  google: TranslationEngine;
  ollama: OllamaClient;
  ai: AiService;
  cloud: Pick<CloudService, 'engine'>;
  account: Pick<AccountService, 'tier'>;
  dictionary: Pick<DictionaryService, 'glossaryFor' | 'officialTexts'>;
  projects: Pick<ProjectService, 'memory'>;
  log: Logger;
}

/** Авто-перевод: задача по `jobId` (отмена — `op:cancel`), пауза и продолжение. */
export function registerTranslationHandlers(router: IpcRouter, deps: TranslationHandlerDeps): void {
  const gates = new Map<string, PauseGate>();

  const engines = createEngineResolver(deps);

  router.handle(
    'translation:start',
    async ({ jobId, gameId, engine, model, provider, target, units, memory, projectId }) => {
      const profile = deps.games.get(gameId).translation;
      if (profile === undefined) {
        throw new AppError('NOT_SUPPORTED', 'This game has no auto-translation', { gameId });
      }
      if (target === profile.source) {
        throw new AppError('VALIDATION', 'Target language is the source language', {
          reason: 'same-language',
        });
      }
      // Авто-перевод — участникам (решение владельца): гость входит через Discord.
      if (!canAutoTranslate(deps.account.tier())) {
        throw new AppError('TIER_REQUIRED', 'Auto-translation needs a Discord sign-in', {
          reason: 'login',
          required: 'participant',
        });
      }
      const operation = deps.operations.begin(jobId);
      const gate = createPauseGate();
      gates.set(jobId, gate);
      try {
        const chosen = await engines.resolve({
          engine,
          ...(model === undefined ? {} : { model }),
          ...(provider === undefined ? {} : { provider }),
        });
        // Словарь игры: официальные термины (собираются из игры при первом переводе) и свои.
        const glossary = await deps.dictionary.glossaryFor(gameId, target, operation.signal);
        // Память переводов по порядку образцов: этот проект (свежие правки из редактора),
        // другие проекты игры, тексты описаний самой игры. Сервис ставит правки человека раньше
        // непроверенных переводов ИИ, порядок внутри групп сохраняется.
        const others = await deps.projects
          .memory(gameId, target, projectId ?? null)
          .catch(() => []);
        const game = (await deps.dictionary.officialTexts(gameId, target)).map(
          ([text, translation]) => ({ text, translation, game: true }),
        );
        deps.log.info('translation: memory', {
          project: memory?.length ?? 0,
          others: others.length,
          game: game.length,
        });
        return await runTranslationJob(
          {
            engine: chosen,
            profile,
            target,
            units,
            glossary,
            memory: [...(memory ?? []), ...others, ...game],
          },
          {
            signal: operation.signal,
            gate,
            onUnits: (event) => deps.events.publish('translation:units', { jobId, ...event }),
            onProgress: (progress) =>
              deps.events.publish('translation:progress', { jobId, ...progress }),
          },
          { log: deps.log },
        );
      } finally {
        gates.delete(jobId);
        operation.end();
      }
    },
  );

  router.handle('translation:pause', ({ jobId }) => {
    gates.get(jobId)?.pause();
    return {};
  });

  router.handle('translation:resume', ({ jobId }) => {
    gates.get(jobId)?.resume();
    return {};
  });
}
