import { AppError } from './errors.js'

/**
 * @typedef {object} Transport
 * @property {(channel: string, payload?: unknown) => Promise<{ ok: boolean, data?: unknown, error?: { code: string, message: string, details?: unknown } }>} invoke
 * @property {(channel: string, payload?: unknown) => void} send
 * @property {(event: string, callback: (payload: any) => void) => () => void} on
 */

/** `window.ultima` from Backend/preload.js; in a plain browser the in-memory mock is loaded. */
const transportReady = /** @type {Promise<Transport>} */ (
  window.ultima
    ? Promise.resolve(window.ultima)
    : import('./mock/index.js').then((mock) => mock.createMockTransport())
)

/** True when running without Electron (browser dev against the mock). */
export const isMock = !window.ultima

/**
 * Calls an invoke channel and unwraps the envelope.
 * @template T
 * @param {string} channel
 * @param {unknown} [payload]
 * @returns {Promise<T>}
 * @throws {AppError}
 */
export async function invoke(channel, payload) {
  const transport = await transportReady
  let envelope
  try {
    envelope = await transport.invoke(channel, payload)
  } catch (cause) {
    throw new AppError('INTERNAL', cause instanceof Error ? cause.message : String(cause))
  }
  if (envelope?.ok) return /** @type {T} */ (envelope.data)
  const error = envelope?.error ?? { code: 'INTERNAL', message: `Malformed reply from ${channel}` }
  throw new AppError(error.code, error.message, error.details)
}

/**
 * Fire-and-forget message to the main process.
 * @param {string} channel
 * @param {unknown} [payload]
 */
export function send(channel, payload) {
  transportReady.then((transport) => transport.send(channel, payload))
}

/**
 * Subscribes to a main-process event. Safe to call before the transport is ready.
 * @param {string} event
 * @param {(payload: any) => void} callback
 * @returns {() => void} unsubscribe
 */
export function on(event, callback) {
  let unsubscribe = null
  let active = true
  transportReady.then((transport) => {
    if (active) unsubscribe = transport.on(event, callback)
  })
  return () => {
    active = false
    unsubscribe?.()
  }
}
