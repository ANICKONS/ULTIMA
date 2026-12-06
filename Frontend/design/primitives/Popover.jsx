import { useRef } from 'react'
import { createPortal } from 'react-dom'
import { cx } from '../cx.js'
import { useLayer } from '../layers/useLayer.js'

const PLACEMENT = {
  top: 'place-top',
  bottom: 'place-bottom',
  'top-start': 'place-top-start',
  'bottom-start': 'place-bottom-start',
  'bottom-end': 'place-bottom-end',
  'right-start': 'place-right-start',
  'left-start': 'place-left-start',
}

/**
 * Floating panel anchored to its trigger with CSS anchor positioning. Escape and outside clicks
 * close it through the LayerProvider. Spread `state.triggerProps` on the trigger.
 * @param {object} props
 * @param {ReturnType<typeof import('./usePopover.js').usePopover>} props.state
 * @param {keyof typeof PLACEMENT} [props.placement]
 * @param {string} [props.label]
 * @param {string} [props.role]
 * @param {boolean} [props.autoFocus]
 * @param {(event: import('react').KeyboardEvent) => void} [props.onKeyDown]
 */
export function Popover({ state, placement = 'bottom-start', label, role = 'dialog', autoFocus = true, onKeyDown, className, children }) {
  const ref = useRef(/** @type {HTMLDivElement | null} */ (null))
  useLayer({ open: state.open, onDismiss: state.close, containerRef: ref, triggerRef: state.triggerRef, autoFocus })
  if (!state.open) return null
  return createPortal(
    <div
      ref={ref}
      role={role}
      aria-label={label}
      tabIndex={-1}
      style={state.anchorStyle}
      onKeyDown={onKeyDown}
      className={cx(
        'anchored z-popover animate-pop-in rounded-lg border border-line bg-surface-2 shadow-pop focus-visible:outline-none',
        PLACEMENT[placement],
        className,
      )}
    >
      {children}
    </div>,
    document.body,
  )
}
