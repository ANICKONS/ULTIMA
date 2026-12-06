import { PackagePlus } from 'lucide-react'
import { Badge, Button } from '@design'
import { useLocale } from '@locales/LocaleContext.js'
import { useNotify } from '@shared/notifications/NotificationsContext.js'
import { useIntegration } from '../shared/integration/useIntegration.js'

const PATCHER_TOOL_ID = 'msc-patcher'
const DOWNLOADED = ['installed', 'update']

/**
 * MSCLoc API inside the game's Mods folder. Shown only once the game folder is known.
 * The install action has no IPC channel yet (see foundation §2.2), so it explains that.
 */
export function PatcherCard({ gameId }) {
  const { t, format } = useLocale()
  const notify = useNotify()
  const text = t.game[gameId].patcher
  const { status } = useIntegration(gameId)
  const { patcher, gamePath } = status
  if (!patcher || !gamePath.valid) return null

  const downloaded = DOWNLOADED.includes(status.tools.find((tool) => tool.id === PATCHER_TOOL_ID)?.state)
  const outdated = patcher.installed && !patcher.upToDate
  const badge = !patcher.installed
    ? { tone: 'neutral', label: text.missing }
    : outdated
      ? { tone: 'warning', label: text.outdated }
      : { tone: 'success', label: text.installed }
  const description = !patcher.installed
    ? text.missingText
    : outdated
      ? format(text.outdatedText, { installed: patcher.installedVersion, version: patcher.version })
      : format(text.installedText, { version: patcher.installedVersion })

  return (
    <div className="rounded-md border border-line bg-surface-2 p-3">
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-body font-medium text-fg">{text.title}</p>
        <Badge tone={badge.tone}>{badge.label}</Badge>
      </div>
      <p className="mt-0.5 text-label font-normal text-fg-3">{downloaded ? description : text.needsTool}</p>
      {(!patcher.installed || outdated) && (
        <Button
          size="sm"
          variant="primary"
          icon={PackagePlus}
          disabled={!downloaded}
          className="mt-3"
          onClick={() => notify({ tone: 'info', title: text.notReadyTitle, description: text.notReadyBody })}
        >
          {outdated ? text.update : text.install}
        </Button>
      )}
    </div>
  )
}
