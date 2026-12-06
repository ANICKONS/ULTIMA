// ─────────────────────────────────────────────────────────────────────────────
//  core/ipc/register.js — the single way to expose a main-process handler.
//
//  register(channel, handler):
//    • the channel must exist in contract.invoke and be registered once;
//    • the sender must be trusted (our window, our origin);
//    • the payload is validated against the channel schema;
//    • the result/throw is wrapped into the { ok, data | error } envelope.
// ─────────────────────────────────────────────────────────────────────────────
const contract = require('./contract');
const { AppError, toEnvelope } = require('../errors');
const { validatePayload } = require('./validate');

/**
 * @param {{ ipcMain: import('electron').IpcMain,
 *           ctx: import('./validate').ValidationContext,
 *           isTrustedSender?: (event: import('electron').IpcMainEvent | import('electron').IpcMainInvokeEvent) => boolean }} options
 */
function createIpcRegistry({ ipcMain, ctx, isTrustedSender = () => true }) {
  const registered = new Set();

  function assertTrusted(event, channel) {
    if (!isTrustedSender(event)) {
      throw new AppError('VALIDATION', `Untrusted sender for ${channel}`, { channel });
    }
  }

  /**
   * Register an invoke handler. `handler(args, event)` receives the validated payload.
   * @param {string} channel
   * @param {(args: any, event: import('electron').IpcMainInvokeEvent) => any} handler
   */
  function register(channel, handler) {
    if (!Object.prototype.hasOwnProperty.call(contract.invoke, channel)) {
      throw new AppError('INTERNAL', `Channel ${channel} is not in the IPC contract`);
    }
    if (registered.has(channel)) throw new AppError('INTERNAL', `Channel ${channel} registered twice`);
    if (typeof handler !== 'function') throw new AppError('INTERNAL', `Handler for ${channel} is not a function`);
    registered.add(channel);
    const schema = contract.invoke[channel];
    const run = toEnvelope(async (event, payload) => {
      assertTrusted(event, channel);
      return handler(validatePayload(schema, payload, ctx), event);
    });
    ipcMain.handle(channel, run);
  }

  /**
   * Register a fire-and-forget listener for a contract.send channel (no payload).
   * @param {string} channel
   * @param {(event: import('electron').IpcMainEvent) => void} handler
   */
  function registerSend(channel, handler) {
    if (!contract.send.includes(channel)) throw new AppError('INTERNAL', `Channel ${channel} is not a send channel`);
    ipcMain.on(channel, (event) => {
      if (!isTrustedSender(event)) {
        console.warn(`[ipc] ignored ${channel} from an untrusted sender`);
        return;
      }
      try {
        handler(event);
      } catch (err) {
        console.error(`[ipc] ${channel} failed:`, err);
      }
    });
  }

  /** Throw if any contract.invoke channel has no handler (keeps contract and code in sync). */
  function assertAllRegistered() {
    const missing = Object.keys(contract.invoke).filter((ch) => !registered.has(ch));
    if (missing.length) throw new AppError('INTERNAL', `IPC channels without a handler: ${missing.join(', ')}`);
  }

  return { register, registerSend, assertAllRegistered };
}

/**
 * Build a typed event emitter for contract.events.
 * @param {() => (import('electron').WebContents | null)} getWebContents
 * @returns {(event: string, payload?: unknown) => void}
 */
function createEmitter(getWebContents) {
  return (event, payload) => {
    if (!contract.events.includes(event)) throw new AppError('INTERNAL', `Event ${event} is not in the IPC contract`);
    const wc = getWebContents();
    if (wc && !wc.isDestroyed()) wc.send(event, payload);
  };
}

module.exports = { createIpcRegistry, createEmitter };
