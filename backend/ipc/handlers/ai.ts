import type { OperationRegistry } from '../../core/operations';
import type { AiService } from '../../services/ai/ai-service';
import type { EventPublisher } from '../events';
import type { IpcRouter } from '../router';

export interface AiHandlerDeps {
  ai: AiService;
  operations: OperationRegistry;
  events: EventPublisher;
}

/** Локальный ИИ: состояние Ollama, запуск, установка, модели. */
export function registerAiHandlers(router: IpcRouter, deps: AiHandlerDeps): void {
  const withOperation = async <T>(
    opId: string,
    task: (operation: {
      signal: AbortSignal;
      onProgress: (phase: string, done: number, total: number) => void;
    }) => Promise<T>,
  ): Promise<T> => {
    const operation = deps.operations.begin(opId);
    try {
      return await task({
        signal: operation.signal,
        onProgress: (phase, done, total) =>
          deps.events.publish('op:progress', { opId, phase, done, total }),
      });
    } finally {
      operation.end();
    }
  };

  router.handle('ai:status', () => deps.ai.status());
  router.handle('ai:start', () => deps.ai.start());
  router.handle('ai:install', ({ opId }) =>
    withOperation(opId, (operation) => deps.ai.install(operation)),
  );
  router.handle('ai:pull', ({ opId, modelId }) =>
    withOperation(opId, (operation) => deps.ai.pull(modelId, operation)),
  );
  router.handle('ai:remove', ({ name }) => deps.ai.remove(name));
  router.handle('ai:uninstall', ({ models }) => deps.ai.uninstall({ models }));
}
