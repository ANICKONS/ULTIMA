import type { OperationRegistry } from '../../core/operations';
import type { IpcRouter } from '../router';

export function registerOpHandlers(
  router: IpcRouter,
  deps: { operations: OperationRegistry },
): void {
  router.handle('op:cancel', ({ opId }) => ({ cancelled: deps.operations.cancel(opId) }));
}
