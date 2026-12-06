import { useState } from 'react'
import { Upload } from 'lucide-react'
import { Badge, cx, ICON_LG } from '@design'
import { useLocale } from '@locales/LocaleContext.js'

const hasFiles = (event) => event.dataTransfer?.types.includes('Files')

/**
 * Compact drop target for mod files; a click opens the file picker.
 * @param {{ fileTypes: string[], onOpen: () => void }} props
 */
export function DropArea({ fileTypes, onOpen }) {
  const { t } = useLocale()
  const [over, setOver] = useState(false)

  return (
    <button
      type="button"
      onClick={onOpen}
      onDragOver={(event) => {
        if (!hasFiles(event)) return
        event.preventDefault()
        setOver(true)
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOver(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        setOver(false)
        onOpen()
      }}
      className={cx(
        'flex w-full items-center gap-4 rounded-lg border border-dashed px-4 py-3.5 text-left transition-colors duration-fast',
        over ? 'border-accent bg-accent/5' : 'border-line bg-surface-1/60 hover:border-line-strong hover:bg-surface-1',
      )}
    >
      <span
        className={cx(
          'grid h-10 w-10 shrink-0 place-items-center rounded-md border bg-surface-2',
          over ? 'border-accent/40 text-accent' : 'border-line text-fg-2',
        )}
      >
        <Upload {...ICON_LG} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-medium text-fg">{over ? t.projects.drop.active : t.projects.drop.title}</span>
        <span className="block truncate text-label font-normal text-fg-3">{t.projects.drop.hint}</span>
      </span>
      <span className="flex shrink-0 gap-1">
        {fileTypes.map((type) => (
          <Badge key={type} mono>
            {type}
          </Badge>
        ))}
      </span>
    </button>
  )
}
