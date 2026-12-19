import type { CloudService } from '../../services/cloud/cloud-service';
import type { IpcRouter } from '../router';

/** Облачные модели: ключи сервисов (только сохранить или удалить) и список моделей. */
export function registerCloudHandlers(router: IpcRouter, deps: { cloud: CloudService }): void {
  router.handle('cloud:status', () => deps.cloud.status());
  router.handle('cloud:setKey', ({ provider, key }) => deps.cloud.setKey(provider, key));
  router.handle('cloud:models', async ({ provider }) => ({
    models: await deps.cloud.models(provider),
  }));
}
