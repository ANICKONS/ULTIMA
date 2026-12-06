import { Boxes } from 'lucide-react'
import { EmptyState, Page, PageBody, PageHeader } from '@design'
import { useLocale } from '@locales/LocaleContext.js'

/** Placeholder until the modpack translation UI is ported. */
export function ModpackPage({ gameId }) {
  const { t } = useLocale()
  const text = t.game[gameId]
  return (
    <Page>
      <PageHeader title={text.routes.modpack} description={text.modpack.subtitle} />
      <PageBody>
        <EmptyState framed icon={Boxes} title={text.modpack.placeholderTitle} description={text.modpack.placeholderBody} />
      </PageBody>
    </Page>
  )
}
