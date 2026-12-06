import { CircleCheck, FolderOpen, HardDrive, ScanSearch, TriangleAlert, X } from 'lucide-react'
import { Badge, Button, FilePath, ICON, IconButton } from '@design'
import { useLocale } from '@locales/LocaleContext.js'
import { useIntegration, useIntegrationActions } from './integration/useIntegration.js'
import { IntegrationSection } from './IntegrationSection.jsx'

/** Game folder: path with its source, or Detect / Choose when it is not set. */
export function GamePathCard({ gameId }) {
  const { t } = useLocale()
  const text = t.integration.gamePath
  const { status, pending } = useIntegration(gameId)
  const actions = useIntegrationActions(gameId)
  const { path, source, valid } = status.gamePath
  const busy = Boolean(pending.gamePath)

  if (!path) {
    return (
      <div className="rounded-md border border-dashed border-line px-3 py-3">
        <p className="text-body text-fg-2">{text.notSet}</p>
        <p className="mt-0.5 text-label font-normal text-fg-3">{text.notSetHint}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant="primary" icon={ScanSearch} loading={busy} onClick={actions.detectGamePath}>
            {text.detect}
          </Button>
          <Button size="sm" icon={FolderOpen} disabled={busy} onClick={actions.pickGamePath}>
            {text.pick}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-md border border-line bg-surface-2 p-3">
      <div className="flex items-start gap-2.5">
        <HardDrive {...ICON} aria-hidden className="mt-0.5 shrink-0 text-fg-3" />
        <FilePath path={path} className="flex-1" />
      </div>
      {!valid && (
        <p className="mt-2 flex items-center gap-1.5 text-label text-warning">
          <TriangleAlert size={14} strokeWidth={1.75} aria-hidden />
          {text.invalid}
        </p>
      )}
      <div className="mt-3 flex items-center gap-1.5">
        <Badge tone={valid ? 'success' : 'warning'} icon={valid ? CircleCheck : TriangleAlert}>
          {source === 'detected' ? text.detected : text.saved}
        </Badge>
        <span className="flex-1" />
        <IconButton size="sm" icon={FolderOpen} label={text.change} disabled={busy} onClick={actions.pickGamePath} />
        <IconButton size="sm" icon={X} label={text.clear} disabled={busy} onClick={actions.clearGamePath} />
      </div>
    </div>
  )
}

export function GamePathSection({ gameId }) {
  const { t } = useLocale()
  return (
    <IntegrationSection title={t.integration.gamePath.title}>
      <GamePathCard gameId={gameId} />
    </IntegrationSection>
  )
}
