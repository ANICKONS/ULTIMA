import { createContext, useContext } from 'react'

/**
 * @typedef {object} Layer
 * @property {boolean} modal        makes the app root inert while open
 * @property {boolean} trapFocus    keeps Tab inside the layer
 * @property {Element | null} restoreTo   focused again when the layer closes
 * @property {() => HTMLElement | null} getContainer
 * @property {(node: Node) => boolean} contains   the layer and its trigger count as "inside"
 * @property {(reason: 'escape' | 'outside') => void} dismiss
 */

/**
 * @typedef {object} LayerApi
 * @property {(layer: Layer) => () => void} register
 * @property {(node: HTMLElement | null) => void} rootRef   attach to the app root; it is inert while a modal is open
 */

export const LayerContext = createContext(/** @type {LayerApi | null} */ (null))

/** @returns {LayerApi} */
export function useLayers() {
  const api = useContext(LayerContext)
  if (!api) throw new Error('LayerProvider is missing')
  return api
}
