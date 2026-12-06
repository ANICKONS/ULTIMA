/**
 * @typedef {'info' | 'success' | 'warning' | 'danger'} ToastTone
 * @typedef {{ id: number, tone: ToastTone, title: string, description?: string, durationMs: number }} Toast
 * @typedef {{ tone?: ToastTone, title: string, description?: string, durationMs?: number }} ToastInput
 */

const MAX_VISIBLE = 4
const DEFAULT_DURATION_MS = 5000

/** Small external store for toasts (read with useSyncExternalStore). */
export function createToastStore() {
  /** @type {Toast[]} */
  let toasts = []
  let nextId = 1
  const listeners = new Set()
  const timers = new Map()

  const emit = () => listeners.forEach((listener) => listener())

  function dismiss(id) {
    window.clearTimeout(timers.get(id))
    timers.delete(id)
    const next = toasts.filter((toast) => toast.id !== id)
    if (next.length !== toasts.length) {
      toasts = next
      emit()
    }
  }

  /** @param {ToastInput} input */
  function push({ tone = 'info', title, description, durationMs = DEFAULT_DURATION_MS }) {
    const toast = { id: nextId++, tone, title, description, durationMs }
    toasts = [...toasts, toast].slice(-MAX_VISIBLE)
    if (durationMs > 0) timers.set(toast.id, window.setTimeout(() => dismiss(toast.id), durationMs))
    emit()
    return toast.id
  }

  return {
    push,
    dismiss,
    getSnapshot: () => toasts,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
