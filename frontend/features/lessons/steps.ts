// Ход по шагам урока: следующий шаг с учётом условий `when` и номер шага среди видимых.
// Без React и DOM: это проверяют тесты.
import type { LessonStep } from './types';

/** Шаг в счёте «шаг N из M». */
const shown = (step: LessonStep): boolean => step.when?.() !== false;
/**
 * На шаг можно встать: он показывается, и то, что ему нужно, на месте. Шаги окна, которое не
 * открыли (шаг «откройте мод» пропустили), не держат урок: иначе он вернулся бы назад.
 */
const reachable = (step: LessonStep): boolean => shown(step) && step.requires?.() !== false;

/**
 * Следующий шаг в сторону `direction`, пропуская шаги, чьё условие сейчас ложно.
 * `'end'` — шагов дальше нет (урок пройден), `'start'` — назад некуда.
 */
export function stepAfter(
  steps: readonly LessonStep[],
  from: number,
  direction: 1 | -1,
): number | 'end' | 'start' {
  for (let index = from + direction; index >= 0 && index < steps.length; index += direction) {
    const step = steps[index];
    if (step !== undefined && reachable(step)) return index;
  }
  return direction === 1 ? 'end' : 'start';
}

/**
 * Номер шага и сколько всего шагов. Позади — шаги, которые человек видел (`seen`); без этого
 * списка — те, что показываются сейчас. Впереди — те, что сейчас показываются: пройденный шаг
 * пути или сделанное дело уже скрыты, но из счёта не пропадают («шаг 1 из 1» в конце).
 */
export function progressOf(
  steps: readonly LessonStep[],
  index: number,
  seen?: readonly number[],
): { position: number; total: number } {
  let before = 0;
  let after = 0;
  steps.forEach((step, at) => {
    if (at < index) {
      if (seen === undefined ? shown(step) : seen.includes(at)) before += 1;
    } else if (at > index && shown(step)) {
      after += 1;
    }
  });
  const position = before + 1;
  return { position, total: position + after };
}

/**
 * Есть ли куда идти назад: видимый шаг до этого. Из окна поверх экрана (новый проект) назад
 * за окно не идём: тот шаг сделан, раз окно открыто.
 */
export function canGoBack(steps: readonly LessonStep[], index: number): boolean {
  const previous = stepAfter(steps, index, -1);
  if (typeof previous !== 'number') return false;
  return steps[index]?.inWindow !== true || steps[previous]?.inWindow === true;
}

/**
 * Куда вернуться, когда условие шага `requires` перестало выполняться (окно закрыли): к
 * ближайшему видимому шагу до него, у которого такого условия нет или оно выполняется.
 */
export function stepBefore(steps: readonly LessonStep[], index: number): number | 'start' {
  for (let at = index - 1; at >= 0; at -= 1) {
    const step = steps[at];
    if (step !== undefined && reachable(step)) return at;
  }
  return 'start';
}
