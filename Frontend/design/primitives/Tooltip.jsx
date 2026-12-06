import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAnchorStyle } from '../anchor.js'
import { cx } from '../cx.js'

const PLACEMENT = {
  top: 'place-top',
  bottom: 'place-bottom',
  left: 'place-left',
  right: 'place-right',
}

const HOVER_DELAY_MS = 450

/**
 * Visual hint for its child. The child must carry its own accessible name (the tooltip is
 * aria-hidden), e.g. IconButton passes the same text as aria-label.
 * @param {object} props
 * @param {import('react').ReactNode} props.content
 * @param {'top' | 'bottom' | 'left' | 'right'} [props.placement]
 * @param {boolean} [props.disabled]
 * @param {string} [props.className]   classes of the wrapper (default inline-flex)
 */
export function Tooltip({ content, placement = 'top', disabled = false, className, children }) {
  const [open, setOpen] = useState(false)
  const timer = useRef(0)
  const anchorStyle = useAnchorStyle()

  const show = (delay) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setOpen(true), delay)
  }
  const hide = () => {
    window.clearTimeout(timer.current)
    setOpen(false)
  }

  useEffect(() => () => window.clearTimeout(timer.current), [])

  useEffect(() => {
    if (!open) return undefined
    const onKeyDown = (event) => event.key === 'Escape' && setOpen(false)
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

  return (
    <span
      data-anchor=""
      className={className ?? 'inline-flex'}
      style={anchorStyle}
      onPointerEnter={() => show(HOVER_DELAY_MS)}
      onPointerLeave={hide}
      onPointerDown={hide}
      onFocus={(event) => event.target.matches(':focus-visible') && show(0)}
      onBlur={hide}
    >
      {children}
      {open && !disabled && content &&
        createPortal(
          <div
            aria-hidden
            style={anchorStyle}
            className={cx(
              'anchored pointer-events-none z-popover max-w-64 animate-fade-in rounded-md border border-line',
              'bg-surface-4 px-2 py-1 text-label text-fg shadow-pop',
              PLACEMENT[placement],
            )}
          >
            {content}
          </div>,
          document.body,
        )}
    </span>
  )
}
