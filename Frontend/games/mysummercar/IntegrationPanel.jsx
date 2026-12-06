import { useLocale } from '@locales/LocaleContext.js'
import { GamePathSection } from '../shared/GamePathCard.jsx'
import { IntegrationGate } from '../shared/IntegrationGate.jsx'
import { ToolsSection } from '../shared/ToolsSection.jsx'
import { PatcherCard } from './PatcherCard.jsx'

/** MSC: game folder, MscLocTool + MSCLoc API, and the patcher inside the game. */
export function IntegrationPanel({ gameId }) {
  const { t } = useLocale()
  return (
    <IntegrationGate gameId={gameId}>
      <GamePathSection gameId={gameId} />
      <ToolsSection gameId={gameId} descriptions={t.game[gameId].tools}>
        <PatcherCard gameId={gameId} />
      </ToolsSection>
    </IntegrationGate>
  )
}
