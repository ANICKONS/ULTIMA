import { useEffect, useMemo } from 'react'
import en from './en.js'
import { format, plural } from './format.js'
import { createFormatters } from './intl.js'
import { LocaleContext } from './LocaleContext.js'
import ru from './ru.js'

const DICTIONARIES = { ru, en }

/**
 * Provides `t` for the current language. Game plugins contribute their own dictionaries, which
 * end up under `t.game.<id>`.
 * @param {object} props
 * @param {string} props.language                                     from settings.general.appLanguage
 * @param {Record<string, { ru: object, en: object }>} [props.gameLocales]
 */
export function LocaleProvider({ language, gameLocales = {}, children }) {
  const lang = language in DICTIONARIES ? language : 'ru'

  const value = useMemo(() => {
    const game = Object.fromEntries(
      Object.entries(gameLocales).map(([id, dictionaries]) => [id, dictionaries[lang] ?? dictionaries.ru]),
    )
    return {
      lang,
      t: { ...DICTIONARIES[lang], game },
      format,
      plural: (forms, count, vars) => plural(lang, forms, count, vars),
      ...createFormatters(lang),
    }
  }, [lang, gameLocales])

  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  return <LocaleContext value={value}>{children}</LocaleContext>
}
