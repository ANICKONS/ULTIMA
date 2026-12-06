// ─────────────────────────────────────────────────────────────────────────────
//  preload.js — the only bridge between the renderer and main (foundation §2.1).
//
//  window.ultima = { invoke, send, on }, restricted to the channel lists of
//  core/ipc/contract.js. Runs sandboxed: vite bundles this file together with
//  the contract (pure data) into a single script.
// ─────────────────────────────────────────────────────────────────────────────
const { contextBridge, ipcRenderer } = require('electron');
const contract = require('./core/ipc/contract');

const INVOKE = new Set(Object.keys(contract.invoke));
const SEND = new Set(contract.send);
const EVENTS = new Set(contract.events);

function unknownChannel(channel) {
  return { ok: false, error: { code: 'VALIDATION', message: `Unknown IPC channel: ${String(channel)}` } };
}

contextBridge.exposeInMainWorld('ultima', Object.freeze({
  /** @returns {Promise<{ ok: true, data: any } | { ok: false, error: { code: string, message: string, details?: object } }>} */
  invoke(channel, payload) {
    if (!INVOKE.has(channel)) return Promise.resolve(unknownChannel(channel));
    return ipcRenderer.invoke(channel, payload);
  },

  send(channel, payload) {
    if (!SEND.has(channel)) throw new Error(`Unknown IPC send channel: ${String(channel)}`);
    ipcRenderer.send(channel, payload);
  },

  /** @returns {() => void} unsubscribe */
  on(event, callback) {
    if (!EVENTS.has(event)) throw new Error(`Unknown IPC event: ${String(event)}`);
    if (typeof callback !== 'function') throw new Error('IPC event callback must be a function');
    const listener = (_event, data) => callback(data);
    ipcRenderer.on(event, listener);
    return () => ipcRenderer.removeListener(event, listener);
  },
}));
