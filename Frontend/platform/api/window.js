import { on, send } from '../bridge.js'

export const minimizeWindow = () => send('window:minimize')
export const toggleMaximizeWindow = () => send('window:toggleMaximize')
export const closeWindow = () => send('window:close')

/** @param {(payload: { maximized: boolean }) => void} callback */
export const onMaximizedChanged = (callback) => on('window:maximizedChanged', callback)
