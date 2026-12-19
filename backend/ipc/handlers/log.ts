import type { Logger } from '../../core/log-types';
import type { RateLimiter } from '../../core/rate-limit';
import type { IpcRouter } from '../router';

export interface LogHandlerDeps {
  /** Логгер со scope `frontend`. */
  frontendLog: Logger;
  limiter: RateLimiter;
}

export function registerLogHandlers(router: IpcRouter, deps: LogHandlerDeps): void {
  router.handle('log:write', ({ level, message, details }) => {
    // Зациклившаяся ошибка во frontend не должна забить лог.
    if (!deps.limiter.take()) return { accepted: false };
    if (details === undefined) deps.frontendLog[level](message);
    else deps.frontendLog[level](message, details);
    return { accepted: true };
  });
}
