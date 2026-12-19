// Вкладки разделов: подчёркивание цвета игры едет к выбранной вкладке.
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { cx } from '../cx';

export interface TabItem<T extends string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  count?: number | null;
}

export function Tabs<T extends string>(props: {
  value: T;
  items: readonly TabItem<T>[];
  onChange: (value: T) => void;
  label: string;
  className?: string;
  /** Свои атрибуты вкладки (метка для уроков). */
  itemAttrs?: (value: T) => Record<string, string>;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState<CSSProperties>({ opacity: 0 });

  useLayoutEffect(() => {
    const root = rootRef.current;
    const active = root?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (root == null || active == null) return undefined;
    const measure = () =>
      setIndicator({
        width: active.offsetWidth - 16,
        transform: `translateX(${active.offsetLeft + 8}px)`,
      });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [props.value, props.items.length]);

  return (
    <div
      ref={rootRef}
      role="tablist"
      aria-label={props.label}
      className={cx('relative flex gap-1', props.className)}
    >
      {props.items.map((item) => {
        const selected = item.value === props.value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={selected}
            {...props.itemAttrs?.(item.value)}
            onClick={() => props.onChange(item.value)}
            className={cx(
              'flex h-10 items-center gap-2 rounded-control px-3.5 text-body font-medium transition-colors duration-200',
              selected ? 'text-fg' : 'text-fg-3 hover:bg-white/5 hover:text-fg-2',
            )}
          >
            {item.icon}
            {item.label}
            {item.count != null && (
              <span
                className={cx(
                  'tabular rounded-md px-1.5 text-caption font-semibold transition-colors',
                  selected ? 'bg-game/20 text-fg' : 'bg-white/6 text-fg-3',
                )}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
      <span
        aria-hidden
        className="absolute -bottom-px left-0 h-0.5 rounded-full bg-game shadow-[0_0_12px_rgb(var(--game)/0.7)] transition-[transform,width] duration-(--dur-slow) ease-enter"
        style={indicator}
      />
    </div>
  );
}
