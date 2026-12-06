import { AppError } from '../errors.js'
import { createHandlers } from './handlers.js'

/** Mimics IPC latency so loading states are visible in the browser. */
const LATENCY_MS = 120
const SEND_CHANNELS = ['window:minimize', 'window:toggleMaximize', 'window:close']

/**
 * Same surface as `window.ultima` (Backend/preload.js), backed by in-memory handlers.
 * @returns {import('../bridge.js').Transport}
 */
export function createMockTransport() {
  const listeners = new Map()
  const emit = (event, payload) => listeners.get(event)?.forEach((callback) => callback(payload))
  const handlers = createHandlers(emit)

  return {
    async invoke(channel, payload = {}) {
      await new Promise((resolve) => setTimeout(resolve, LATENCY_MS))
      const handler = handlers[channel]
      if (!handler) return { ok: false, error: { code: 'VALIDATION', message: `Unknown channel: ${channel}` } }
      try {
        return { ok: true, data: structuredClone(await handler(payload)) }
      } catch (error) {
        const appError = error instanceof AppError ? error : new AppError('INTERNAL', String(error))
        return { ok: false, error: { code: appError.code, message: appError.message, details: appError.details } }
      }
    },

    // Window controls do nothing in a browser tab.
    send(channel) {
      if (!SEND_CHANNELS.includes(channel)) console.warn(`[mock] unknown send channel: ${channel}`)
    },

    on(event, callback) {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event).add(callback)
      return () => listeners.get(event)?.delete(callback)
    },
  }
}
