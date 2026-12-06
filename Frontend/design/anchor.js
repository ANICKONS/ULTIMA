import { useId } from 'react'

/**
 * Unique CSS anchor name for a trigger and its floating element. Pass the style to both:
 * the trigger also gets `data-anchor`, the floating element the `anchored place-…` classes.
 * @returns {{ '--anchor': string }}
 */
export function useAnchorStyle() {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  return { '--anchor': `--a-${id}` }
}
