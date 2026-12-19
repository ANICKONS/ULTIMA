// Вход через Discord из любого места (профиль, приветствие, авто-перевод, настройки):
// итог — один тост.
import { toast, toastError } from '../../app/toasts';
import { useT } from '../../locales/i18n';
import { IpcError } from '../../platform/ipc';
import { signIn } from './account-store';

export function useSignIn(): (onDone?: () => void) => void {
  const t = useT();
  const account = t.account;
  return (onDone) => {
    void signIn()
      .then((status) => {
        toast({ tone: 'success', title: account.signedIn(status.user?.name ?? '') });
        onDone?.();
      })
      .catch((error: unknown) => {
        const code = error instanceof IpcError ? error.code : null;
        const reason = error instanceof IpcError ? error.details?.reason : undefined;
        if (code === 'ABORTED' && reason !== 'timeout') return; // отменил сам
        if (code === 'ABORTED') {
          toast({ tone: 'warning', title: account.timeout, message: account.timeoutText });
        } else if (reason === 'denied') {
          toast({ tone: 'info', title: account.denied, message: account.deniedText });
        } else {
          toastError(error, t, account.failed);
        }
      });
  };
}
