import { useCallback, useRef, useState } from 'react'
import { useAnchorStyle } from '../anchor.js'

/**
 * State for a trigger + floating layer pair (Popover, Menu). Spread `triggerProps` on the
 * trigger: it sets the ref, the CSS anchor and aria-expanded, and toggles on click.
 */
export function usePopover() {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef(/** @type {HTMLElement | null} */ (null))
  const anchorStyle = useAnchorStyle()
  const close = useCallback(() => setOpen(false), [])
  const toggle = useCallback(() => setOpen((value) => !value), [])
  return {
    open,
    close,
    toggle,
    triggerRef,
    anchorStyle,
    triggerProps: {
      ref: triggerRef,
      style: anchorStyle,
      'data-anchor': '',
      'aria-expanded': open,
      onClick: toggle,
    },
  }
}
