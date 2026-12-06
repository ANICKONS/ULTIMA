const RELATIVE_STEPS = [
  { unit: 'year', ms: 365 * 24 * 3600_000 },
  { unit: 'month', ms: 30 * 24 * 3600_000 },
  { unit: 'week', ms: 7 * 24 * 3600_000 },
  { unit: 'day', ms: 24 * 3600_000 },
  { unit: 'hour', ms: 3600_000 },
  { unit: 'minute', ms: 60_000 },
]

/**
 * Date, number and size formatters for one language.
 * @param {string} lang
 */
export function createFormatters(lang) {
  const dateTime = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' })
  const relative = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' })
  const number = new Intl.NumberFormat(lang)
  const percent = new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 0 })
  const megabytes = new Intl.NumberFormat(lang, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 })
  const kilobytes = new Intl.NumberFormat(lang, { style: 'unit', unit: 'kilobyte', maximumFractionDigits: 0 })

  return {
    /** @param {string | number | Date} value */
    formatDate: (value) => dateTime.format(new Date(value)),

    /**
     * "5 minutes ago", "yesterday"… relative to `now`.
     * @param {string | number | Date} value
     * @param {number} now
     */
    formatRelative(value, now) {
      const diff = new Date(value).getTime() - now
      const step = RELATIVE_STEPS.find(({ ms }) => Math.abs(diff) >= ms)
      if (!step) return relative.format(0, 'minute')
      return relative.format(Math.round(diff / step.ms), step.unit)
    },

    /** @param {number} value */
    formatNumber: (value) => number.format(value),

    /** @param {number} ratio 0…1 */
    formatPercent: (ratio) => percent.format(ratio),

    /** @param {number} bytes */
    formatBytes: (bytes) =>
      bytes >= 1024 * 1024 ? megabytes.format(bytes / (1024 * 1024)) : kilobytes.format(Math.max(1, bytes / 1024)),
  }
}
