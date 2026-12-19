// Обновления во frontend: копия состояния из main. Установка — через страж ухода: несохранённый
// проект или идущий авто-перевод сначала спросят, как при закрытии окна.
import type { UpdateStatus } from '@shared/updates';
import { requestLeave } from '../../app/navigation';
import { call, subscribe } from '../../platform/ipc';
import { createStore, useStore } from '../../shared/store';

export const updateStore = createStore<UpdateStatus | null>(null);
/** Окно «Обновление ULTIMA» (подтверждение установки) и кнопка, из которой оно выросло. */
const windowStore = createStore<{ open: boolean; origin: HTMLElement | null }>({
  open: false,
  origin: null,
});

let subscribed = false;

export async function loadUpdates(): Promise<UpdateStatus> {
  if (!subscribed) {
    subscribed = true;
    subscribe('updates:changed', (status) => updateStore.set(status));
  }
  const status = await call('updates:status', {});
  updateStore.set(status);
  return status;
}

export async function checkUpdates(): Promise<UpdateStatus> {
  const status = await call('updates:check', {});
  updateStore.set(status);
  return status;
}

export async function downloadUpdate(): Promise<UpdateStatus> {
  const status = await call('updates:download', {});
  updateStore.set(status);
  return status;
}

/** Перезапустить и обновить: ULTIMA закроется, установщик откроет её снова. */
export function installUpdate(onError: (error: unknown) => void): void {
  requestLeave(() => void call('updates:install', {}).catch(onError));
}

export function openUpdateWindow(origin: HTMLElement | null): void {
  windowStore.set({ open: true, origin });
}

export function closeUpdateWindow(): void {
  windowStore.set((state) => ({ ...state, open: false }));
}

export function useUpdateWindow(): { open: boolean; origin: HTMLElement | null } {
  return useStore(windowStore, (state) => state);
}

export function useUpdates<T>(select: (state: UpdateStatus | null) => T): T {
  return useStore(updateStore, select);
}
