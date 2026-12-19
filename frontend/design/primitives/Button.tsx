import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { cx, toneClass, type Tone } from '../cx';
import { Spinner } from './Spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'tinted' | 'solid' | 'frost';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'xl';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  tone?: Tone;
  size?: ButtonSize;
  icon?: ReactNode;
  iconRight?: ReactNode;
  loading?: boolean;
  /** Иконка и рамка окрашиваются в оттенок только при наведении (кнопки тулбара 1.x). */
  hoverTone?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

const SIZE_CLASS: Record<ButtonSize, string> = {
  sm: 'btn-sm',
  md: '',
  lg: 'btn-lg',
  xl: 'btn-xl',
};

export function Button({
  variant = 'secondary',
  tone = 'neutral',
  size = 'md',
  icon,
  iconRight,
  loading = false,
  hoverTone = false,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        'btn',
        `btn-${variant}`,
        SIZE_CLASS[size],
        toneClass(tone),
        hoverTone && 'btn-hover-tone',
        className,
      )}
      disabled={disabled === true || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {/* Стекло: размытие на неподвижном слое, сама кнопка при наведении меняет только рамку. */}
      {variant === 'frost' && <span className="frost-layer mat-frost" aria-hidden />}
      {loading ? <Spinner size={14} /> : icon}
      {children}
      {iconRight}
    </button>
  );
}
