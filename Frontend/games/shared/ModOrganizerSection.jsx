import { FolderOpen, FolderTree } from 'lucide-react'
import { Badge, Button, FilePath, ICON } from '@design'
import { useLocale } from '@locales/LocaleContext.js'
import { useIntegration, useIntegrationActions } from './integration/useIntegration.js'
import { IntegrationSection } from './IntegrationSection.jsx'

/** Mod Organizer 2 instance and profile. Renders nothing when the status has no `modOrganizer`. */
export function ModOrganizerSection({ gameId }) {
  const { t } = useLocale()
  const text = t.integration.mo2
  const { status, pending } = useIntegration(gameId)
  const { pickModOrganizer } = useIntegrationActions(gameId)
  const mo2 = status.modOrganizer
  if (!mo2) return null
  const busy = Boolean(pending.mo2)

  return (
    <IntegrationSection title={text.title}>
      {mo2.instanceDir ? (
        <div className="rounded-md border border-line bg-surface-2 p-3">
          <p className="text-caption text-fg-3">{text.instance}</p>
          <div className="mt-1 flex items-start gap-2.5">
            <FolderTree {...ICON} aria-hidden className="mt-0.5 shrink-0 text-fg-3" />
            <FilePath path={mo2.instanceDir} className="flex-1" />
          </div>
          <div className="mt-3 flex items-center gap-2">
            <span className="text-label text-fg-3">{text.profile}</span>
            {mo2.profile ? <Badge tone="accent">{mo2.profile}</Badge> : <span className="text-label text-fg-4">{text.noProfile}</span>}
            <span className="flex-1" />
            <Button size="sm" variant="ghost" loading={busy} onClick={pickModOrganizer}>
              {text.change}
            </Button>
          </div>
        </div>
      ) : (
        <div className="rounded-md border border-dashed border-line px-3 py-3">
          <p className="text-body text-fg-2">{text.notSet}</p>
          <p className="mt-0.5 text-label font-normal text-fg-3">{text.notSetHint}</p>
          <Button size="sm" icon={FolderOpen} loading={busy} onClick={pickModOrganizer} className="mt-3">
            {text.pick}
          </Button>
        </div>
      )}
    </IntegrationSection>
  )
}
