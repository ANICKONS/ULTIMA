import { RotateCw, TriangleAlert } from 'lucide-react'
import { Button, EmptyState } from '@design'
import { useLocale } from '@locales/LocaleContext.js'

/** Inline fallback for a page or panel; the rest of the window keeps working. */
export function PanelError({ error, reset }) {
  const { t } = useLocale()
  return (
    <EmptyState
      icon={TriangleAlert}
      title={t.panelError.title}
      description={error instanceof Error ? error.message : undefined}
      actions={
        <Button size="sm" icon={RotateCw} onClick={reset}>
          {t.panelError.retry}
        </Button>
      }
    />
  )
}
