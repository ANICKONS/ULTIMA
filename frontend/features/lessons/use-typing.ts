// Реплика Искры печатается: несколько букв за кадр, около секунды на реплику. Без анимации
// (настройка или система) — сразу целиком; нажатие на текст допечатывает его. Печатаются
// видимые символы реплики (rich-text.ts): разметка не печатается. Прилетела Искра — печать
// начинается, когда место раскрылось (flight.ts).
import { useCallback, useEffect, useRef, useState } from 'react';
import { reducedMotion, typingHoldUntil } from './flight';
import { richLength } from './rich-text';

const CHARS_PER_FRAME = 3;

/** Сколько символов реплики уже видно. */
export function useTyping(text: string): { count: number; finish: () => void } {
  const [state, setState] = useState({ text, count: 0 });
  const skip = useRef(false);
  // Новая реплика — с начала.
  const count = state.text === text ? state.count : 0;

  useEffect(() => {
    skip.current = false;
    const length = richLength(text);
    let frame = 0;
    let shown = 0;
    const tick = () => {
      const waiting = !skip.current && performance.now() < typingHoldUntil();
      if (!waiting) {
        shown =
          skip.current || reducedMotion() ? length : Math.min(length, shown + CHARS_PER_FRAME);
        setState({ text, count: shown });
      }
      if (shown < length) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [text]);

  const finish = useCallback(() => {
    skip.current = true;
  }, []);
  return { count, finish };
}
