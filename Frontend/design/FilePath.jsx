import { Fragment } from 'react'
import { cx } from './cx.js'

const SEPARATOR = /([\\/])/

/**
 * A file-system path that wraps only after separators (`D:\Steam\…\Game`),
 * never in the middle of a folder name. Full path in the title on hover.
 * @param {{ path: string, className?: string }} props
 */
export function FilePath({ path, className }) {
  const parts = String(path).split(SEPARATOR)
  return (
    <p className={cx('selectable min-w-0 font-mono text-label font-normal text-fg', className)} title={path}>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {part}
          {SEPARATOR.test(part) && <wbr />}
        </Fragment>
      ))}
    </p>
  )
}
