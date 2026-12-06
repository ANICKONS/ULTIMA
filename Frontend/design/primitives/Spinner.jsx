import { LoaderCircle } from 'lucide-react'
import { cx } from '../cx.js'

/**
 * @param {{ size?: number, label?: string, className?: string }} props
 * Without `label` the spinner is decorative (aria-hidden).
 */
export function Spinner({ size = 16, label, className }) {
  return (
    <LoaderCircle
      size={size}
      strokeWidth={1.75}
      role={label ? 'status' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cx('shrink-0 animate-spin', className)}
    />
  )
}
