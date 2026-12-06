import { RotateCw, Unplug } from 'lucide-react'
import { Button, EmptyState, Spinner } from '@design'
import { useLocale } from '@locales/LocaleContext.js'
import { errorCode } from '@platform/errors.js'
import { useIntegration, useIntegrationActions } from './integration/useIntegration.js'

/**
 * Loading and error states of an integration panel; renders `children` once the status is known.
 * @param {{ gameId: string, children: any }} props
 */
export function IntegrationGate({ gameId, children }) {
  const { t } = useLocale()
  const { status, error, pending } = useIntegration(gameId)
  const { refresh } = useIntegrationActions(gameId)

  if (status) return children
  if (error && !pending.status) {
    return (
      <EmptyState
        icon={Unplug}
        title={t.integration.loadFailed}
        description={t.errors[errorCode(error)]}
        actions={
          <Button size="sm" icon={RotateCw} onClick={refresh}>
            {t.integration.retry}
          </Button>
        }
      />
    )
  }
  return (
    <div className="flex justify-center py-10 text-fg-3">
      <Spinner size={18} label={t.design.loading} />
    </div>
  )
}
