const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

/**
 * Returns a copy of `base` with `patch` merged in. Only keys that exist in `base` are taken,
 * nested plain objects merge recursively, arrays and primitives replace.
 * @template T
 * @param {T} base
 * @param {unknown} patch
 * @returns {T}
 */
export function deepMergeKnown(base, patch) {
  if (!isPlainObject(base) || !isPlainObject(patch)) return base
  const out = { ...base }
  for (const [key, value] of Object.entries(patch)) {
    if (!(key in base)) continue
    out[key] = isPlainObject(base[key]) ? deepMergeKnown(base[key], value) : value
  }
  return out
}
