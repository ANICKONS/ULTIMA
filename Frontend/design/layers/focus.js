const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

/** @param {HTMLElement} container */
export function getFocusable(container) {
  return [...container.querySelectorAll(FOCUSABLE)].filter(
    (el) => !el.closest('[inert]') && el.getClientRects().length > 0,
  )
}

/**
 * Focuses `[data-autofocus]`, then the first focusable element, then the container itself.
 * @param {HTMLElement} container
 */
export function focusFirst(container) {
  const preferred = container.querySelector('[data-autofocus]')
  const target = preferred ?? getFocusable(container)[0] ?? container
  target.focus({ preventScroll: true })
}

/**
 * Keeps Tab / Shift+Tab inside the container.
 * @param {KeyboardEvent} event
 * @param {HTMLElement} container
 */
export function trapTab(event, container) {
  const items = getFocusable(container)
  if (items.length === 0) {
    event.preventDefault()
    container.focus()
    return
  }
  const first = items[0]
  const last = items[items.length - 1]
  const active = document.activeElement
  const outside = !container.contains(active)
  if (event.shiftKey && (active === first || outside)) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && (active === last || outside)) {
    event.preventDefault()
    first.focus()
  }
}
