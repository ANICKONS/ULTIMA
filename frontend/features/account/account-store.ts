// Аккаунт во frontend: копия состояния из main (уровень, пользователь Discord). Уровень здесь
// только показывается: авто-перевод гостю закрывает main.
import { GUEST_STATUS, type AccountStatus } from '@shared/account';
import { call, subscribe } from '../../platform/ipc';
import { createStore, useStore } from '../../shared/store';

export const accountStore = createStore<AccountStatus>(GUEST_STATUS);

let loginOp: string | null = null;
let subscribed = false;

export async function loadAccount(): Promise<AccountStatus> {
  if (!subscribed) {
    subscribed = true;
    subscribe('account:changed', (status) => accountStore.set(status));
  }
  const status = await call('account:status', {});
  accountStore.set(status);
  return status;
}

/** Вход через Discord: окно в приложении Discord или браузер откроет main; ждём подтверждения. */
export async function signIn(): Promise<AccountStatus> {
  const opId = crypto.randomUUID();
  loginOp = opId;
  accountStore.set((state) => ({ ...state, pending: true, signInVia: null }));
  try {
    const status = await call('account:login', { opId });
    accountStore.set(status);
    return status;
  } catch (error) {
    accountStore.set((state) => ({ ...state, pending: false, signInVia: null }));
    throw error;
  } finally {
    if (loginOp === opId) loginOp = null;
  }
}

export async function cancelSignIn(): Promise<void> {
  if (loginOp !== null) await call('op:cancel', { opId: loginOp });
}

/** Вход ждёт подтверждения в приложении Discord — продолжить его в браузере. */
export async function signInWithBrowser(): Promise<void> {
  await call('account:useBrowser', {});
}

export async function signOut(): Promise<void> {
  accountStore.set(await call('account:logout', {}));
}

export async function refreshAccount(): Promise<AccountStatus> {
  const status = await call('account:refresh', {});
  accountStore.set(status);
  return status;
}

export function useAccount<T>(select: (state: AccountStatus) => T): T {
  return useStore(accountStore, select);
}
