import { CircleCheck, CircleDashed, CircleX, LoaderCircle, TriangleAlert } from 'lucide-react'

/**
 * Aggregated readiness of a game integration.
 * - blocked: a required tool is missing (`ready` is false);
 * - attention: tools are there, but the game folder is not set or something can be updated;
 * - busy: a tool is being installed.
 * @typedef {'ready' | 'attention' | 'blocked' | 'busy' | 'unknown'} Health
 */

/** @param {import('./integrationStore.js').IntegrationEntry} entry @returns {Health} */
export function getHealth({ status, pending }) {
  if (!status) return 'unknown'
  const installing = status.tools.some((tool) => tool.state === 'installing')
  if (installing || Object.keys(pending).some((key) => key.startsWith('tool:'))) return 'busy'
  if (!status.ready) return 'blocked'
  const needsCare = status.tools.some((tool) => tool.state === 'update' || tool.state === 'corrupt')
  if (!status.gamePath.valid || needsCare) return 'attention'
  return 'ready'
}

export const HEALTH_TONE = {
  ready: 'success',
  attention: 'warning',
  blocked: 'danger',
  busy: 'accent',
  unknown: 'neutral',
}

export const HEALTH_ICON = {
  ready: { icon: CircleCheck, className: 'text-success' },
  attention: { icon: TriangleAlert, className: 'text-warning' },
  blocked: { icon: CircleX, className: 'text-danger' },
  busy: { icon: LoaderCircle, className: 'animate-spin text-accent' },
  unknown: { icon: CircleDashed, className: 'text-fg-4' },
}
