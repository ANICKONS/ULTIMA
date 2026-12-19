import type { CommandOutput } from '@shared/ipc/contract';
import { isAllowedExternalUrl } from '../../app/external-links';
import { originOf } from '../../app/navigation';
import { AppError } from '../../core/errors';
import type { Logger } from '../../core/log-types';
import type { IpcRouter } from '../router';

export interface AppHandlerDeps {
  info: CommandOutput<'app:info'>;
  openExternal: (url: string) => Promise<void>;
  log: Logger;
}

export function registerAppHandlers(router: IpcRouter, deps: AppHandlerDeps): void {
  router.handle('app:info', () => deps.info);

  router.handle('app:openExternal', async ({ url }) => {
    if (!isAllowedExternalUrl(url)) {
      deps.log.warn('Blocked external link', originOf(url) ?? 'invalid url');
      throw new AppError('FORBIDDEN', 'Link is not allowed');
    }
    await deps.openExternal(url);
    return {};
  });
}
