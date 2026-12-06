import { BookOpen } from 'lucide-react'
import { EmptyState, Page, PageBody, PageHeader } from '@design'
import { useLocale } from '@locales/LocaleContext.js'

/** Placeholder until the dictionary is ported. */
export function DictionaryPage({ gameName }) {
  const { t, format } = useLocale()
  return (
    <Page>
      <PageHeader title={t.dictionary.title} description={format(t.dictionary.subtitle, { game: gameName })} />
      <PageBody>
        <EmptyState framed icon={BookOpen} title={t.dictionary.placeholderTitle} description={t.dictionary.placeholderBody} />
      </PageBody>
    </Page>
  )
}
