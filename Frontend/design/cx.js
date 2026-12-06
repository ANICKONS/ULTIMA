/**
 * Joins class names, skipping falsy values.
 * @param {...(string | false | null | undefined | 0)} parts
 * @returns {string}
 */
export function cx(...parts) {
  return parts.filter(Boolean).join(' ')
}

/** Default props for lucide icons across the app. */
export const ICON = Object.freeze({ size: 16, strokeWidth: 1.75 })
export const ICON_LG = Object.freeze({ size: 18, strokeWidth: 1.75 })
