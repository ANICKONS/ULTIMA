import { useSyncExternalStore } from 'react'

const TICK_MS = 30_000
let now = Date.now()
const listeners = new Set()
let timer = 0

function subscribe(listener) {
  listeners.add(listener)
  if (listeners.size === 1) {
    timer = window.setInterval(() => {
      now = Date.now()
      listeners.forEach((notify) => notify())
    }, TICK_MS)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) window.clearInterval(timer)
  }
}

const getSnapshot = () => now

/**
 * Current time that refreshes every 30 s, for relative dates. Keeps render pure (no Date.now()
 * inside components).
 * @returns {number}
 */
export function useNow() {
  return useSyncExternalStore(subscribe, getSnapshot)
}
