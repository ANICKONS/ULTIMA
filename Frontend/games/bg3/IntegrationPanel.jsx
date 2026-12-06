import { useLocale } from '@locales/LocaleContext.js'
import { GamePathSection } from '../shared/GamePathCard.jsx'
import { IntegrationGate } from '../shared/IntegrationGate.jsx'
import { ModOrganizerSection } from '../shared/ModOrganizerSection.jsx'
import { ToolsSection } from '../shared/ToolsSection.jsx'

/** BG3: game folder, LSLib Divine + .NET 8, Mod Organizer 2. */
export function IntegrationPanel({ gameId }) {
  const { t } = useLocale()
  return (
    <IntegrationGate gameId={gameId}>
      <GamePathSection gameId={gameId} />
      <ToolsSection gameId={gameId} descriptions={t.game[gameId].tools} />
      <ModOrganizerSection gameId={gameId} />
    </IntegrationGate>
  )
}
