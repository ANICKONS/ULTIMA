// Стек слоёв: окна, поповеры, меню. Esc и клик снаружи закрывают только верхний слой
// (в 1.x Esc проходил сквозь окно и закрывал панель под ним). Пока открыто модальное окно,
// корень приложения и нижние окна получают `inert`: фокус и клики туда не попадают.
import { useEffect, useId, useRef } from 'react';
import { createStore, useStore } from '../../shared/store';

interface LayerEntry {
  id: string;
  modal: boolean;
  dismiss: (() => void) | null;
}

const stack = createStore<readonly LayerEntry[]>([]);

function topmost(): LayerEntry | undefined {
  return stack.get().at(-1);
}

let listening = false;
function ensureKeyListener(): void {
  if (listening) return;
  listening = true;
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const top = topmost();
      if (top?.dismiss == null) return;
      event.preventDefault();
      event.stopPropagation();
      top.dismiss();
    },
    true,
  );
}

/** Регистрирует слой, пока `active`. Возвращает его id и признак «перекрыт другим окном». */
export function useLayer(options: {
  active: boolean;
  modal: boolean;
  onDismiss?: (() => void) | null;
}) {
  const id = useId();
  const dismissRef = useRef(options.onDismiss ?? null);
  useEffect(() => {
    dismissRef.current = options.onDismiss ?? null;
  });

  useEffect(() => {
    if (!options.active) return undefined;
    ensureKeyListener();
    const entry: LayerEntry = {
      id,
      modal: options.modal,
      dismiss: () => dismissRef.current?.(),
    };
    stack.set((current) => [...current, entry]);
    return () => {
      stack.set((current) => current.filter((item) => item.id !== id));
    };
  }, [id, options.active, options.modal]);

  const covered = useStore(stack, (entries) => {
    const index = entries.findIndex((entry) => entry.id === id);
    return index !== -1 && entries.slice(index + 1).some((entry) => entry.modal);
  });
  const isTop = useStore(stack, (entries) => entries.at(-1)?.id === id);
  return { id, covered, isTop };
}

/** Сколько модальных окон открыто (экскурсия по окну настроек ждёт, только если поверх ещё одно). */
export function useModalCount(): number {
  return useStore(stack, (entries) => entries.filter((entry) => entry.modal).length);
}

/** Есть ли открытое модальное окно: корень приложения тогда `inert`. */
export function useModalOpen(): boolean {
  return useStore(stack, (entries) => entries.some((entry) => entry.modal));
}

/** Фокусируемые элементы внутри контейнера, в порядке обхода. */
export function focusables(root: HTMLElement): HTMLElement[] {
  const selector =
    'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return [...root.querySelectorAll<HTMLElement>(selector)].filter(
    (element) => !element.hasAttribute('inert') && element.offsetParent !== null,
  );
}
