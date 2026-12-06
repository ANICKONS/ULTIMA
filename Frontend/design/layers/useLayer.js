import { useEffect, useEffectEvent, useRef } from 'react'
import { useLayers } from './LayerContext.js'
import { focusFirst } from './focus.js'

/**
 * Registers an open layer in the LayerProvider stack.
 * @param {object} options
 * @param {boolean} options.open
 * @param {(reason: 'escape' | 'outside') => void} [options.onDismiss]
 * @param {import('react').RefObject<HTMLElement | null>} options.containerRef
 * @param {import('react').RefObject<HTMLElement | null>} [options.triggerRef]
 * @param {boolean} [options.modal]
 * @param {boolean} [options.autoFocus]
 */
export function useLayer({ open, onDismiss, containerRef, triggerRef, modal = false, autoFocus = true }) {
  const { register } = useLayers()
  const dismiss = useEffectEvent((reason) => onDismiss?.(reason))

  // Element focused before the layer opened. Kept across StrictMode's effect re-run so focus
  // returns to the real opener, and cleared once the layer is closed.
  const opener = useRef(/** @type {Element | null} */ (null))

  useEffect(() => {
    if (!open) {
      opener.current = null
      return undefined
    }
    opener.current ??= document.activeElement
    const unregister = register({
      modal,
      trapFocus: modal,
      restoreTo: opener.current,
      getContainer: () => containerRef.current,
      contains: (node) =>
        Boolean(containerRef.current?.contains(node) || triggerRef?.current?.contains(node)),
      dismiss: (reason) => dismiss(reason),
    })
    if (autoFocus && containerRef.current) focusFirst(containerRef.current)
    return unregister
  }, [open, register, modal, autoFocus, containerRef, triggerRef])
}
