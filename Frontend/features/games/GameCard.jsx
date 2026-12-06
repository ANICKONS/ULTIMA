import { Badge } from '@design'
import { useLocale } from '@locales/LocaleContext.js'

/**
 * Poster card on the game selection screen. `accent` scopes the game's palette to the card,
 * so hover and the "current" badge use that game's colour.
 * @param {{ name: string, poster: string, accent: string, fileTypes: string[], current: boolean, onSelect: () => void }} props
 */
export function GameCard({ name, poster, accent, fileTypes, current, onSelect }) {
  const { t } = useLocale()
  return (
    <button
      type="button"
      data-game={accent}
      onClick={onSelect}
      aria-current={current || undefined}
      className="group flex w-44 flex-col overflow-hidden rounded-xl border border-line bg-surface-1 text-left transition-colors duration-base hover:border-accent/60 focus-visible:outline-offset-4 [@media(min-height:800px)]:w-56"
    >
      <span className="block aspect-[2/3] overflow-hidden bg-surface-2">
        <img
          src={poster}
          alt=""
          decoding="async"
          className="h-full w-full object-cover transition-transform duration-slow ease-standard group-hover:scale-[1.03]"
        />
      </span>
      <span className="flex items-start gap-2 p-3">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body-lg font-medium text-fg">{name}</span>
          <span className="block truncate font-mono text-caption font-normal text-fg-3">{fileTypes.join('  ')}</span>
        </span>
        {current && <Badge tone="accent">{t.games.current}</Badge>}
      </span>
    </button>
  )
}
