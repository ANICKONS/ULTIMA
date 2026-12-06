import logo from '@assets/brand/logo.webp'
import { Page } from '@design'
import { useLocale } from '@locales/LocaleContext.js'
import { GameCard } from './GameCard.jsx'

/**
 * First run and "All games": pick the game to work with.
 * @param {object} props
 * @param {{ id: string, name: string, poster: string, accent: string, fileTypes: string[] }[]} props.games
 * @param {string | null} props.currentId
 * @param {(id: string) => void} props.onSelect
 */
export function GamesPage({ games, currentId, onSelect }) {
  const { t } = useLocale()
  return (
    <Page>
      <div className="mx-auto flex min-h-full w-full max-w-[1000px] flex-col items-center justify-center px-8 py-8">
        <img src={logo} alt="" className="h-10 w-10 opacity-90" />
        <h1 className="mt-4 text-display text-fg">{t.games.title}</h1>
        <p className="mt-2 max-w-md text-center text-body-lg text-fg-3">{t.games.subtitle}</p>
        <ul className="mt-8 flex flex-wrap justify-center gap-5">
          {games.map((game) => (
            <li key={game.id}>
              <GameCard
                name={game.name}
                poster={game.poster}
                accent={game.accent}
                fileTypes={game.fileTypes}
                current={game.id === currentId}
                onSelect={() => onSelect(game.id)}
              />
            </li>
          ))}
        </ul>
      </div>
    </Page>
  )
}
