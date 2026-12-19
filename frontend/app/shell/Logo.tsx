import logo from '../../assets/brand/logo.webp';
import { cx } from '../../design/cx';

/** Знак ULTIMA. `glow` — фирменное свечение 1.x вокруг логотипа на экране приветствия. */
export function Logo({
  size = 20,
  glow = false,
  className,
}: {
  size?: number;
  glow?: boolean;
  className?: string;
}) {
  return (
    <img
      src={logo}
      alt=""
      width={size}
      height={size}
      draggable={false}
      className={cx(
        'select-none',
        glow && 'drop-shadow-[0_0_28px_rgb(139_92_246/0.45)]',
        className,
      )}
    />
  );
}
