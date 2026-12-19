// Подсказка после короткой задержки. Обёртка `display: contents` ловит наведение и фокус
// с вложенного элемента, не меняя раскладку; позиция считается от него при показе.
// Подсказка живёт в портале и не перехватывает мышь.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const DELAY_MS = 420;

export function Tooltip(props: {
  label: ReactNode;
  side?: 'top' | 'bottom' | 'right';
  children: ReactNode;
}) {
  const [style, setStyle] = useState<CSSProperties | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const wrapper = useRef<HTMLSpanElement>(null);
  const side = props.side ?? 'bottom';

  useEffect(() => () => clearTimeout(timer.current), []);

  const show = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const element = wrapper.current?.firstElementChild;
      if (element == null) return;
      const rect = element.getBoundingClientRect();
      if (side === 'right') {
        setStyle({
          left: rect.right + 8,
          top: rect.top + rect.height / 2,
          transform: 'translateY(-50%)',
        });
      } else {
        setStyle({
          left: rect.left + rect.width / 2,
          top: side === 'top' ? rect.top - 8 : rect.bottom + 8,
          transform: side === 'top' ? 'translate(-50%, -100%)' : 'translateX(-50%)',
        });
      }
    }, DELAY_MS);
  };
  const hide = () => {
    clearTimeout(timer.current);
    setStyle(null);
  };

  return (
    <span
      ref={wrapper}
      className="contents"
      onPointerEnter={show}
      onPointerLeave={hide}
      onPointerDown={hide}
      onFocus={(event) => {
        if ((event.target as HTMLElement).matches(':focus-visible')) show();
      }}
      onBlur={hide}
    >
      {props.children}
      {style !== null &&
        createPortal(
          <div
            role="tooltip"
            className="mat-tooltip pointer-events-none fixed z-[var(--z-tooltip)] max-w-72 px-2.5 py-1.5 text-label text-fg"
            style={{ ...style, animation: 'fade-in 160ms var(--ease-standard)' }}
          >
            {props.label}
          </div>,
          document.body,
        )}
    </span>
  );
}
