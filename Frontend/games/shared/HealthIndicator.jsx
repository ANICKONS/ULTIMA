import { StatusDot } from '@design'
import { HEALTH_ICON, HEALTH_TONE } from './integration/health.js'
import { useHealth } from './integration/useIntegration.js'

/** Status dot for the game switcher. */
export function HealthDot({ gameId, className }) {
  const { health, label } = useHealth(gameId)
  return <StatusDot tone={HEALTH_TONE[health]} pulse={health === 'busy'} label={label} className={className} />
}

/** Status icon for the collapsed dock strip. */
export function HealthIcon({ gameId, size = 18 }) {
  const { health, label } = useHealth(gameId)
  const { icon: Icon, className } = HEALTH_ICON[health]
  return <Icon size={size} strokeWidth={1.75} role="img" aria-label={label} className={className} />
}
