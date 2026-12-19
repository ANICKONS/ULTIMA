import type { IntegrationHealth } from '@shared/games';
import type { Tone } from '../../design/cx';

export const HEALTH_TONE: Record<IntegrationHealth, Tone> = {
  ready: 'success',
  attention: 'warning',
  blocked: 'danger',
};
