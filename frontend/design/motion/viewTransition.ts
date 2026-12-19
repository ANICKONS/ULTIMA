import { flushSync } from 'react-dom';

function motionReduced(): boolean {
  return (
    document.documentElement.dataset.motion === 'reduced' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Смена экрана через View Transitions: старый экран тает, новый проявляется, а элементы
 * с одинаковым `view-transition-name` (обложка игры в хабе и в шапке игры) перелетают
 * на новое место. Без поддержки или при «меньше движения» — мгновенно.
 */
export function withViewTransition(update: () => void): void {
  if (motionReduced() || typeof document.startViewTransition !== 'function') {
    update();
    return;
  }
  clearSection();
  document.startViewTransition(() => {
    flushSync(update);
  });
}

let sectionToken = 0;

function clearSection(): void {
  sectionToken++;
  const root = document.documentElement;
  delete root.dataset.vt;
  root.style.removeProperty('--vt-clip');
}

/**
 * Смена вкладки или раздела (разделы игры, страницы настроек). Снимок экрана «до» лежит
 * поверх живого экрана и тает только в области раздела: прямоугольник `area`, верх
 * которого можно опустить до низа элемента `below` (вкладки игры). Вне области сразу
 * виден живой экран, поэтому шапка, вкладки и окно настроек стоят ровно и не темнеют.
 * Стили — `:root[data-vt='section']` в motion.css.
 *
 * Почему не opacity на содержимом: предок с opacity < 1 отрезает размытие
 * (backdrop-filter) у вложенных матовых панелей от того, что лежит за ним. Пока шло
 * проявление, точечная сетка под панелями была резкой, а размытие появлялось рывком в
 * конце анимации. Снимок всего экрана снимается с верным размытием (снимок отдельного
 * элемента — нет: его панели тоже теряют размытие), живой экран под ним тоже верен, а
 * содержимое раздела только сдвигается (transform).
 */
export function withSectionTransition(
  area: HTMLElement | null,
  update: () => void,
  below?: HTMLElement | null,
): void {
  if (area === null || motionReduced() || typeof document.startViewTransition !== 'function') {
    update();
    return;
  }
  clearSection();
  const root = document.documentElement;
  const token = sectionToken;
  const rect = area.getBoundingClientRect();
  const top = Math.max(rect.top, below?.getBoundingClientRect().bottom ?? rect.top);
  const right = window.innerWidth - rect.right;
  const bottom = window.innerHeight - rect.bottom;
  root.style.setProperty('--vt-clip', `inset(${top}px ${right}px ${bottom}px ${rect.left}px)`);
  root.dataset.vt = 'section';
  const transition = document.startViewTransition(() => {
    flushSync(update);
  });
  void transition.finished.finally(() => {
    // Новый переход мог начаться раньше, чем закончился этот: метки остаются ему.
    if (token === sectionToken) clearSection();
  });
}
