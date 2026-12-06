import { useCallback, useEffect, useMemo, useRef } from 'react'
import { LayerContext } from './LayerContext.js'
import { trapTab } from './focus.js'

/**
 * Stack of open layers (popovers, menus, modals). Only the top layer reacts to Escape and
 * outside clicks. Modal layers trap focus and make the app root (attached with `rootRef`)
 * inert. `inert` is set on the DOM node directly, so it is already gone when focus returns
 * to the opener in the same tick.
 */
export function LayerProvider({ children }) {
  const stack = useRef(/** @type {import('./LayerContext.js').Layer[]} */ ([]))
  const root = useRef(/** @type {HTMLElement | null} */ (null))
  const modalCount = useRef(0)

  const syncInert = useCallback(() => {
    if (root.current) root.current.inert = modalCount.current > 0
  }, [])

  const rootRef = useCallback(
    (node) => {
      root.current = node
      syncInert()
    },
    [syncInert],
  )

  const register = useCallback(
    (layer) => {
      stack.current = [...stack.current, layer]
      if (layer.modal) {
        modalCount.current += 1
        syncInert()
      }
      return () => {
        stack.current = stack.current.filter((entry) => entry !== layer)
        if (layer.modal) {
          modalCount.current -= 1
          syncInert()
        }
        // Return focus to the opener unless the user already moved it somewhere else.
        const active = document.activeElement
        const focusLost = !active || active === document.body
        const { restoreTo } = layer
        if (focusLost && restoreTo instanceof HTMLElement && restoreTo.isConnected) {
          restoreTo.focus({ preventScroll: true })
        }
      }
    },
    [syncInert],
  )

  useEffect(() => {
    const top = () => stack.current[stack.current.length - 1]

    function onKeyDown(event) {
      const layer = top()
      if (!layer) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        layer.dismiss('escape')
      } else if (event.key === 'Tab' && layer.trapFocus) {
        const container = layer.getContainer()
        if (container) trapTab(event, container)
      }
    }

    function onPointerDown(event) {
      const layer = top()
      if (layer && !layer.contains(/** @type {Node} */ (event.target))) layer.dismiss('outside')
    }

    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('pointerdown', onPointerDown, true)
    }
  }, [])

  const value = useMemo(() => ({ register, rootRef }), [register, rootRef])
  return <LayerContext value={value}>{children}</LayerContext>
}
