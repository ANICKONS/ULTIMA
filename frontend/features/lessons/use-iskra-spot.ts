// Место Искры (карточка шага, Искра в углу): появилось — Искра прилетает сюда из прежнего
// места и место раскрывается из неё; уходит — сворачивается в Искру, и она летит дальше.
// Сама Искра места помечена `data-iskra-avatar`: её ищут внутри места (карточка
// перерисовывает голову, когда вздрагивает, — элемент Искры может смениться).
import { useLayoutEffect, useState, type RefObject } from 'react';
import { arrive, leaveSpot, type SpotFrame } from './flight';

const avatarOf = (surface: HTMLElement): HTMLElement | null =>
  surface.querySelector<HTMLElement>('[data-iskra-avatar]');

export function useIskraSpot(params: {
  surface: RefObject<HTMLElement | null>;
  /** Вырез и обводка шага на момент ухода: следующий шаг ведёт их отсюда. */
  frame?: () => SpotFrame | null;
  /** Ждать ли нового места, когда это уйдёт (урок продолжается). */
  expect: () => boolean;
}): object {
  // Своё у каждого места: прилетать в самого себя не нужно.
  const [owner] = useState(() => ({}));
  const { surface, frame, expect } = params;
  useLayoutEffect(() => {
    const node = surface.current;
    const face = node === null ? null : avatarOf(node);
    if (node === null || face === null) return undefined;
    const arrival = arrive(owner, node, face);
    return () => {
      arrival.stop();
      const latest = avatarOf(node);
      if (latest !== null) leaveSpot(owner, node, latest, frame?.() ?? null, expect);
    };
  }, [owner]); // eslint-disable-line react-hooks/exhaustive-deps -- один раз на место
  return owner;
}
