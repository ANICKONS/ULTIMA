// Где стоит карточка шага урока относительно выреза.

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const GAP = 14;
const MARGIN = 12;

/**
 * Карточка — под элементом, иначе над ним, сбоку; элемент на весь экран (таблица строк) —
 * в его правом нижнем углу. Без элемента — посередине. `avoid` — окно, в котором элемент
 * (новый проект): карточка встаёт сбоку от окна, напротив элемента, и не закрывает поля.
 */
export function placeCard(
  ring: Box | null,
  card: { width: number; height: number },
  view: { width: number; height: number; top: number },
  avoid: Box | null = null,
): { left: number; top: number } {
  const clampX = (x: number) => Math.min(view.width - card.width - MARGIN, Math.max(MARGIN, x));
  const clampY = (y: number) =>
    Math.min(view.height - card.height - MARGIN, Math.max(view.top + MARGIN, y));
  if (ring === null) {
    return {
      left: (view.width - card.width) / 2,
      top: clampY((view.height - card.height) / 2),
    };
  }
  const centerX = ring.left + ring.width / 2 - card.width / 2;
  const centerY = ring.top + ring.height / 2 - card.height / 2;
  if (avoid !== null) {
    if (avoid.left + avoid.width + GAP + card.width <= view.width - MARGIN) {
      return { left: avoid.left + avoid.width + GAP, top: clampY(centerY) };
    }
    if (avoid.left - GAP - card.width >= MARGIN) {
      return { left: avoid.left - GAP - card.width, top: clampY(centerY) };
    }
  }
  const bottom = ring.top + ring.height;
  const right = ring.left + ring.width;
  if (bottom + GAP + card.height <= view.height - MARGIN) {
    return { left: clampX(centerX), top: bottom + GAP };
  }
  if (ring.top - GAP - card.height >= view.top + MARGIN) {
    return { left: clampX(centerX), top: ring.top - GAP - card.height };
  }
  if (right + GAP + card.width <= view.width - MARGIN) {
    return { left: right + GAP, top: clampY(centerY) };
  }
  if (ring.left - GAP - card.width >= MARGIN) {
    return { left: ring.left - GAP - card.width, top: clampY(centerY) };
  }
  return {
    left: clampX(right - card.width - MARGIN * 2),
    top: clampY(bottom - card.height - MARGIN * 2),
  };
}
