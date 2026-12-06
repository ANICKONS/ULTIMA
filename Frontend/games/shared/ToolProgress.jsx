import { Button, ProgressBar } from '@design'
import { useLocale } from '@locales/LocaleContext.js'
import { useIntegration } from './integration/useIntegration.js'

/** Live install progress from `tools:progress`; bytes are shown while downloading. */
export function ToolProgress({ gameId, tool, onCancel }) {
  const { t, format, formatBytes } = useLocale()
  const text = t.integration.tools
  const progress = useIntegration(gameId).progress[tool.id]
  const phase = text.phase[progress?.phase ?? 'download']
  const sized = progress && progress.total > 0
  const ratio = sized ? progress.received / progress.total : null
  const detail = sized
    ? format(text.progress, {
        phase,
        bytes: format(text.progressBytes, { received: formatBytes(progress.received), total: formatBytes(progress.total) }),
      })
    : format(text.progressPhase, { phase })

  return (
    <div className="flex flex-col gap-1.5">
      <ProgressBar value={ratio} label={format(text.progressLabel, { name: tool.name })} />
      <div className="flex min-h-7 items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-label font-normal tabular-nums text-fg-2">
          {detail}
        </span>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {text.cancel}
        </Button>
      </div>
    </div>
  )
}
