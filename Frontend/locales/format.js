/**
 * Fills `{name}` placeholders. Unknown placeholders stay as they are, so a missing variable is
 * visible instead of silently empty.
 * @param {string} template
 * @param {Record<string, string | number>} [vars]
 * @returns {string}
 */
export function format(template, vars = {}) {
  return template.replace(/\{(\w+)\}/g, (match, key) => (key in vars ? String(vars[key]) : match))
}

/**
 * Picks the plural form for `count` (Intl.PluralRules categories) and fills `{count}`.
 * @param {string} lang
 * @param {Partial<Record<Intl.LDMLPluralRule, string>> & { other: string }} forms
 * @param {number} count
 * @param {Record<string, string | number>} [vars]
 */
export function plural(lang, forms, count, vars = {}) {
  const category = new Intl.PluralRules(lang).select(count)
  return format(forms[category] ?? forms.other, { count, ...vars })
}
