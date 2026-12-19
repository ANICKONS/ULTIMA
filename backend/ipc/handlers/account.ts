import type { OperationRegistry } from '../../core/operations';
import type { AccountService } from '../../services/account/account-service';
import type { IpcRouter } from '../router';

/** Аккаунт: состояние, вход через Discord (операция с `opId`), выход и проверка. */
export function registerAccountHandlers(
  router: IpcRouter,
  deps: { account: AccountService; operations: OperationRegistry },
): void {
  router.handle('account:status', () => deps.account.status());
  router.handle('account:login', async ({ opId }) => {
    const operation = deps.operations.begin(opId);
    try {
      return await deps.account.login(operation.signal);
    } finally {
      operation.end();
    }
  });
  router.handle('account:useBrowser', () => {
    deps.account.useBrowser();
    return {};
  });
  router.handle('account:logout', () => deps.account.logout());
  router.handle('account:refresh', () => deps.account.refresh());
}
