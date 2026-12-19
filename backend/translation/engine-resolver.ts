// Движок задачи перевода по выбору пользователя: Google, локальный ИИ (Ollama) или облачная
// модель. Общий для редактора (`translation:start`) и перевода сборок.
import { findCatalogModel } from '@shared/ai';
import type { EngineChoice } from '@shared/engine-choice';
import { AppError } from '../core/errors';
import type { AiService } from '../services/ai/ai-service';
import type { CloudService } from '../services/cloud/cloud-service';
import type { OllamaClient } from '../services/ai/ollama-client';
import { createOllamaEngine } from './engines/ollama';
import type { TranslationEngine } from './types';

export interface EngineResolver {
  /**
   * Локальный ИИ: Ollama не запущена — запускаем, модели нет — ошибка сразу. Облачная
   * модель: нет ключа или модели — ошибка сразу (`no-key`, `no-model`).
   */
  resolve(choice: EngineChoice): Promise<TranslationEngine>;
}

export interface EngineResolverDeps {
  google: TranslationEngine;
  ollama: OllamaClient;
  ai: Pick<AiService, 'status' | 'start'>;
  cloud: Pick<CloudService, 'engine'>;
}

export function createEngineResolver(deps: EngineResolverDeps): EngineResolver {
  return {
    async resolve({ engine, model, provider }) {
      if (engine === 'google') return deps.google;
      if (engine === 'cloud') {
        if (provider === undefined) {
          throw new AppError('VALIDATION', 'Cloud service is not chosen', {
            reason: 'no-provider',
          });
        }
        return deps.cloud.engine(provider, model ?? '');
      }
      if (model === undefined) {
        throw new AppError('VALIDATION', 'Local model is not chosen', { reason: 'no-model' });
      }
      const status = await deps.ai.status();
      if (status.server === 'missing') {
        throw new AppError('NOT_FOUND', 'Ollama is not installed', { reason: 'no-ollama' });
      }
      const installed =
        status.server === 'running' ? status.installed : (await deps.ai.start()).installed;
      if (!installed.some((item) => item.name === model)) {
        throw new AppError('NOT_FOUND', 'Local model is not installed', { reason: 'no-model' });
      }
      return createOllamaEngine({
        client: deps.ollama,
        model,
        prompt: findCatalogModel(model)?.prompt ?? 'instruct',
      });
    },
  };
}
