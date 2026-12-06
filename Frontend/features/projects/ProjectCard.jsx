import { Clock, Ellipsis, FolderOpen, Package, PencilLine, Trash2 } from 'lucide-react'
import { Badge, Card, ICON, IconButton, Menu, ProgressBar, Tooltip, usePopover } from '@design'
import { useLocale } from '@locales/LocaleContext.js'
import { useNow } from '@shared/useNow.js'

/**
 * @param {{ project: import('@platform/api/projects.js').ProjectSummary, onAction: (action: string, project: object) => void }} props
 */
export function ProjectCard({ project, onAction }) {
  const { t, format, formatDate, formatNumber, formatPercent, formatRelative } = useLocale()
  const now = useNow()
  const menu = usePopover()
  const text = t.projects.card
  const { total, translated } = project.stats
  const ratio = total ? translated / total : null

  const items = [
    { id: 'open', label: text.open, icon: FolderOpen, onSelect: () => onAction('open', project) },
    { id: 'rename', label: text.rename, icon: PencilLine, onSelect: () => onAction('rename', project) },
    { type: 'separator', id: 'separator' },
    { id: 'delete', label: text.delete, icon: Trash2, danger: true, onSelect: () => onAction('delete', project) },
  ]

  return (
    <Card interactive className="relative flex flex-col gap-4 p-4">
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-line bg-surface-3 text-fg-2">
          <Package {...ICON} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="line-clamp-2 break-words text-body-lg font-medium text-fg">
            {/* Stretched button: the whole card opens the project, the menu stays clickable above it. */}
            <button
              type="button"
              onClick={() => onAction('open', project)}
              className="text-left after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-accent"
            >
              {project.name}
            </button>
          </h3>
          <p className="truncate font-mono text-label font-normal text-fg-3">{project.sourceFile}</p>
        </div>
        <IconButton {...menu.triggerProps} icon={Ellipsis} label={text.menu} size="sm" active={menu.open} aria-haspopup="menu" className="relative -mr-1 -mt-1" />
        <Menu state={menu} items={items} label={text.menu} placement="bottom-end" />
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-2 text-label">
          <span className="truncate font-normal text-fg-3">
            {total === null ? text.notCounted : format(text.lines, { translated: formatNumber(translated), total: formatNumber(total) })}
          </span>
          {ratio !== null && <span className="tabular-nums text-fg-2">{formatPercent(ratio)}</span>}
        </div>
        <ProgressBar value={ratio ?? 0} tone={ratio === 1 ? 'success' : 'accent'} label={project.name} />
      </div>

      <div className="flex items-center justify-between gap-2">
        <Tooltip content={formatDate(project.updatedAt)} className="relative inline-flex min-w-0">
          <span className="flex min-w-0 items-center gap-1.5 text-label font-normal text-fg-3">
            <Clock size={14} strokeWidth={1.75} aria-hidden className="shrink-0" />
            <time dateTime={project.updatedAt} className="truncate">
              {format(text.updated, { when: formatRelative(project.updatedAt, now) })}
            </time>
          </span>
        </Tooltip>
        <Badge mono>{project.targetLanguage.toUpperCase()}</Badge>
      </div>
    </Card>
  )
}
