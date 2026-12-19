// Мелкие элементы управления и индикаторы. Внешний вид — в styles/controls.css.
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { cx, toneClass, type Tone } from '../cx';

export function Switch(props: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.checked}
      aria-label={props.label}
      disabled={props.disabled}
      className="switch disabled:opacity-40"
      onClick={() => props.onChange(!props.checked)}
    />
  );
}

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
}

/** Сегменты с ползунком, который едет к выбранному пункту. */
export function Segmented<T extends string>(props: {
  value: T;
  options: readonly SegmentOption<T>[];
  onChange: (value: T) => void;
  label: string;
  className?: string;
  /** Якорь урока (`data-lesson`). */
  lesson?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<CSSProperties>({ opacity: 0 });

  useLayoutEffect(() => {
    const root = rootRef.current;
    const active = root?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (root == null || active == null) return undefined;
    const measure = () =>
      setThumb({ width: active.offsetWidth, transform: `translateX(${active.offsetLeft - 3}px)` });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [props.value]);

  return (
    <div
      ref={rootRef}
      role="radiogroup"
      aria-label={props.label}
      data-lesson={props.lesson}
      className={cx('segmented mat-raised', props.className)}
    >
      <span className="segmented-thumb" style={thumb} aria-hidden />
      {props.options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === props.value}
          className="segmented-item"
          onClick={() => props.onChange(option.value)}
        >
          {option.icon}
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function ProgressBar(props: {
  value: number | null;
  tone?: Tone;
  className?: string;
  label?: string;
}) {
  const percent =
    props.value === null ? 0 : Math.round(Math.min(1, Math.max(0, props.value)) * 100);
  return (
    <div
      role="progressbar"
      aria-label={props.label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={props.value === null ? undefined : percent}
      className={cx(
        'progress',
        props.value === null && 'progress-indeterminate',
        toneClass(props.tone ?? 'neutral'),
        props.className,
      )}
    >
      <span className="progress-fill" style={{ width: `${percent}%` }} />
    </div>
  );
}

export function StatusDot({
  tone,
  pulse = false,
  className,
}: {
  tone: Tone;
  pulse?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cx('status-dot', toneClass(tone), className)}
      data-pulse={pulse ? '' : undefined}
      aria-hidden
    />
  );
}

export function Badge({
  tone = 'neutral',
  icon,
  solid = false,
  children,
}: {
  tone?: Tone;
  icon?: ReactNode;
  /** Плотная тёмная подложка — для бейджа поверх картинки (обложка игры). */
  solid?: boolean;
  children: ReactNode;
}) {
  return (
    <span className={cx('badge', toneClass(tone))} data-solid={solid ? '' : undefined}>
      {icon}
      {children}
    </span>
  );
}

/** Короткое сведение плашкой («8,1 ГБ»); оттенок — для предупреждения. */
export function MetaChip({
  icon,
  tone,
  title,
  children,
}: {
  icon?: ReactNode;
  tone?: Tone;
  title?: string;
  children: ReactNode;
}) {
  return (
    <span className={cx('meta-chip', tone !== undefined && toneClass(tone))} title={title}>
      {icon}
      {children}
    </span>
  );
}

/** Пояснение в тихой рамке со значком (вместо серого абзаца). */
export function Note({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="note">
      {icon}
      <p>{children}</p>
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="mat-raised inline-flex h-5 min-w-5 items-center justify-center rounded-sm px-1.5 font-mono text-caption text-fg-2">
      {children}
    </kbd>
  );
}

/** Разделитель-пилюля 1.x: подпись капсом между двумя тающими линиями. */
export function PillDivider({
  icon,
  children,
  count,
}: {
  icon?: ReactNode;
  children: ReactNode;
  count?: number;
}) {
  return (
    <div className="flex items-center gap-4" role="separator">
      <span className="h-px flex-1 bg-gradient-to-r from-transparent to-line-hover" />
      <span className="mat-raised mat-frost inline-flex h-8 items-center gap-2.5 rounded-full px-4 text-fg-2">
        {icon}
        <span className="caps">{children}</span>
        {count !== undefined && (
          <span className="tabular rounded-md bg-white/8 px-1.5 text-caption font-semibold text-fg">
            {count}
          </span>
        )}
      </span>
      <span className="h-px flex-1 bg-gradient-to-l from-transparent to-line-hover" />
    </div>
  );
}

export function EmptyState(props: {
  icon: ReactNode;
  title: ReactNode;
  text?: ReactNode;
  action?: ReactNode;
  /** Тихий вариант (1.x «Пустое пространство»): значок без плашки, приглушённый текст. */
  quiet?: boolean;
  className?: string;
}) {
  return (
    <div className={cx('flex flex-col items-center px-6 py-12 text-center', props.className)}>
      {props.quiet === true ? (
        <span className="float-idle mb-4 text-fg-3">{props.icon}</span>
      ) : (
        <span className="squircle mat-raised mb-4 size-14 text-fg-2">{props.icon}</span>
      )}
      <h3
        className={cx(
          'font-semibold',
          props.quiet === true ? 'text-body-lg text-fg-2' : 'text-title text-fg',
        )}
      >
        {props.title}
      </h3>
      {props.text !== undefined && (
        <p
          className={cx(
            'mt-1.5',
            props.quiet === true
              ? 'max-w-[260px] text-label text-fg-4'
              : 'max-w-md text-body text-fg-3',
          )}
        >
          {props.text}
        </p>
      )}
      {props.action !== undefined && <div className="mt-5">{props.action}</div>}
    </div>
  );
}
