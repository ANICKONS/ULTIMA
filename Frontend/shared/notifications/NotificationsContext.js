import { createContext, useContext, useSyncExternalStore } from 'react'

export const NotificationsContext = createContext(
  /** @type {ReturnType<typeof import('./toastStore.js').createToastStore> | null} */ (null),
)

function useStore() {
  const store = useContext(NotificationsContext)
  if (!store) throw new Error('NotificationsProvider is missing')
  return store
}

/**
 * `notify({ tone, title, description })` shows a toast. Strings must already be translated.
 * @returns {(input: import('./toastStore.js').ToastInput) => number}
 */
export function useNotify() {
  return useStore().push
}

/** Current toasts and `dismiss` for the toast stack. */
export function useToasts() {
  const store = useStore()
  const toasts = useSyncExternalStore(store.subscribe, store.getSnapshot)
  return { toasts, dismiss: store.dismiss }
}
