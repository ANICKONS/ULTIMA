import type { ReactNode } from 'react';
import { cx } from '../cx';
import { Button, type ButtonProps } from './Button';
import { Tooltip } from './Tooltip';

export interface IconButtonProps extends Omit<ButtonProps, 'children' | 'icon' | 'iconRight'> {
  icon: ReactNode;
  /** Подпись для подсказки и экранного диктора — обязательна. */
  label: string;
  tooltip?: boolean;
  round?: boolean;
}

export function IconButton({
  icon,
  label,
  tooltip = true,
  round = false,
  className,
  ...rest
}: IconButtonProps) {
  const button = (
    <Button
      variant="ghost"
      aria-label={label}
      className={cx('btn-icon', round && 'rounded-full', className)}
      icon={icon}
      {...rest}
    />
  );
  return tooltip ? <Tooltip label={label}>{button}</Tooltip> : button;
}
