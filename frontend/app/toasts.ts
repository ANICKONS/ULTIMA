// Уведомления-тосты (1.x notify*): тонированное свечение угла и полоска времени жизни.
// Таймер на паузе, пока мышь над тостом. Одновременно видно не больше трёх.
import type { Messages } from '../locales/ru';
import { IpcError } from '../platform/ipc';
import { createStore } from '../shared/store';

export type ToastTone = 'success' | 'info' | 'warning' | 'danger';

export interface Toast {
  id: number;
  tone: ToastTone;
  title: string;
  message?: string;
  action?: { label: string; run: () => void };
  lifeMs: number;
  closing: boolean;
}

const LIFE: Record<ToastTone, number> = { success: 3500, info: 4500, warning: 6000, danger: 7000 };
const MAX_VISIBLE = 3;

export const toastStore = createStore<readonly Toast[]>([]);
let nextId = 1;

export function toast(
  input: Omit<Toast, 'id' | 'lifeMs' | 'closing'> & { lifeMs?: number },
): number {
  const id = nextId;
  nextId += 1;
  const item: Toast = {
    ...input,
    id,
    closing: false,
    lifeMs: input.lifeMs ?? LIFE[input.tone] + (input.action === undefined ? 0 : 3000),
  };
  toastStore.set((items) => {
    const open = items.filter((entry) => !entry.closing);
    const overflow = open.length >= MAX_VISIBLE ? open[0]?.id : undefined;
    return [
      ...items.map((entry) => (entry.id === overflow ? { ...entry, closing: true } : entry)),
      item,
    ];
  });
  return id;
}

export function dismissToast(id: number): void {
  toastStore.set((items) =>
    items.map((item) => (item.id === id ? { ...item, closing: true } : item)),
  );
}

export function removeToast(id: number): void {
  toastStore.set((items) => items.filter((item) => item.id !== id));
}

/** Текст ошибки по коду из локали; сообщение backend идёт только в лог. */
export function errorText(error: unknown, t: Messages): string {
  if (error instanceof IpcError) return t.errors[error.code];
  return t.errors.INTERNAL;
}

export function toastError(error: unknown, t: Messages, title?: string): void {
  const text = errorText(error, t);
  toast({
    tone: 'danger',
    title: title ?? text,
    ...(title === undefined ? {} : { message: text }),
  });
}
