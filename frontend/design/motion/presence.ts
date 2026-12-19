import { useEffect, useState } from 'react';

export type PresenceState = 'enter' | 'open' | 'exit';

/** Длительность выхода по умолчанию: совпадает с --dur-base. */
export const EXIT_MS = 240;

function motionReduced(): boolean {
  return (
    document.documentElement.dataset.motion === 'reduced' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Элемент остаётся в DOM, пока не доиграет анимация выхода (в 1.x окна, смонтированные
 * условием, исчезали без выхода). CSS читает состояние из `data-state`:
 *   появление: enter (один кадр) → open;  исчезновение: exit → размонтирование.
 */
export function usePresence(
  open: boolean,
  exitMs = EXIT_MS,
): { mounted: boolean; state: PresenceState } {
  const [mounted, setMounted] = useState(open);
  const [state, setState] = useState<PresenceState>(open ? 'open' : 'exit');

  // Синхронизация с пропом `open` во время рендера (рекомендованный React способ вместо эффекта).
  const [previousOpen, setPreviousOpen] = useState(open);
  if (open !== previousOpen) {
    setPreviousOpen(open);
    if (open) {
      setMounted(true);
      setState('enter');
    } else {
      setState('exit');
    }
  }

  useEffect(() => {
    if (state === 'enter') {
      // Два кадра: первый рисует начальное состояние, второй запускает переход.
      let second = 0;
      const first = requestAnimationFrame(() => {
        second = requestAnimationFrame(() => setState('open'));
      });
      return () => {
        cancelAnimationFrame(first);
        cancelAnimationFrame(second);
      };
    }
    if (state === 'exit' && mounted) {
      const timer = setTimeout(() => setMounted(false), motionReduced() ? 0 : exitMs);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [state, mounted, exitMs]);

  return { mounted, state };
}
