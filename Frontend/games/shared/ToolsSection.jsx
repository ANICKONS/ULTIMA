import { useLocale } from '@locales/LocaleContext.js'
import { useIntegration } from './integration/useIntegration.js'
import { IntegrationSection } from './IntegrationSection.jsx'
import { ToolRow } from './ToolRow.jsx'

/**
 * Every tool of the game. `descriptions` (tool id → text) comes from the plugin dictionary and
 * falls back to the backend description. `children` render after the list.
 * @param {{ gameId: string, descriptions?: Record<string, string>, children?: any }} props
 */
export function ToolsSection({ gameId, descriptions = {}, children }) {
  const { t } = useLocale()
  const { status } = useIntegration(gameId)
  return (
    <IntegrationSection title={t.integration.tools.title}>
      <div className="flex flex-col gap-2">
        {status.tools.map((tool) => (
          <ToolRow key={tool.id} gameId={gameId} tool={tool} description={descriptions[tool.id] ?? tool.description} />
        ))}
        {children}
      </div>
    </IntegrationSection>
  )
}
