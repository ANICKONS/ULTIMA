import { useState } from 'react'
import { Download, RefreshCw, Trash2 } from 'lucide-react'
import { Badge, Button, ConfirmDialog, IconButton } from '@design'
import { useLocale } from '@locales/LocaleContext.js'
import { useIntegration, useIntegrationActions } from './integration/useIntegration.js'
import { ToolProgress } from './ToolProgress.jsx'

const STATE_TONE = { installed: 'success', missing: 'danger', update: 'warning', corrupt: 'danger', installing: 'accent' }

/**
 * One tool or runtime: state, version, size, Install / Update / Remove, live progress.
 * @param {{ gameId: string, tool: import('@platform/api/integration.js').ToolStatus, description?: string }} props
 */
export function ToolRow({ gameId, tool, description }) {
  const { t, format, formatBytes } = useLocale()
  const text = t.integration.tools
  const { pending } = useIntegration(gameId)
  const actions = useIntegrationActions(gameId)
  const [confirming, setConfirming] = useState(false)
  const busy = Boolean(pending[`tool:${tool.id}`])
  const missingTone = tool.required ? STATE_TONE.missing : 'neutral'

  const version =
    tool.state === 'update' && tool.installedVersion
      ? format(text.versionUpdate, { from: tool.installedVersion, to: tool.version })
      : format(text.version, { version: tool.installedVersion ?? tool.version })

  return (
    <div className="flex flex-col gap-2.5 rounded-md border border-line bg-surface-2 p-3">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <p className="truncate text-body font-medium text-fg">{tool.name}</p>
            {tool.kind === 'runtime' && <Badge>{text.runtime}</Badge>}
          </div>
          {description && <p className="mt-0.5 text-label font-normal text-fg-3">{description}</p>}
        </div>
        {/* A missing optional tool is neutral, a missing required one is an error. */}
        <Badge tone={tool.state === 'missing' ? missingTone : STATE_TONE[tool.state]}>{text.state[tool.state]}</Badge>
      </div>

      {tool.state === 'installing' ? (
        <ToolProgress gameId={gameId} tool={tool} onCancel={() => actions.cancelTool(tool)} />
      ) : (
        // Meta and actions share a line while they fit; otherwise the actions wrap below.
        <div className="flex min-h-7 flex-wrap items-center justify-end gap-x-1.5 gap-y-2">
          <span className="grow whitespace-nowrap font-mono text-caption font-normal text-fg-3">
            {tool.sizeBytes ? format(text.meta, { version, size: formatBytes(tool.sizeBytes) }) : version}
          </span>
          <span className="flex items-center gap-1.5">
            {tool.state === 'missing' && (
              <Button size="sm" variant="primary" icon={Download} loading={busy} onClick={() => actions.installTool(tool)}>
                {text.install}
              </Button>
            )}
            {(tool.state === 'update' || tool.state === 'corrupt') && (
              <Button size="sm" variant="primary" icon={RefreshCw} loading={busy} onClick={() => actions.installTool(tool)}>
                {tool.state === 'update' ? text.update : text.reinstall}
              </Button>
            )}
            {tool.kind === 'tool' && tool.state !== 'missing' && (
              <IconButton size="sm" variant="danger" icon={Trash2} label={text.remove} disabled={busy} onClick={() => setConfirming(true)} />
            )}
          </span>
        </div>
      )}

      <ConfirmDialog
        open={confirming}
        tone="danger"
        title={format(text.removeTitle, { name: tool.name })}
        description={text.removeBody}
        confirmLabel={text.remove}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false)
          actions.removeTool(tool)
        }}
      />
    </div>
  )
}
