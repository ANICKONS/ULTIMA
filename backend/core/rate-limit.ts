export interface RateLimiter {
  /** `true`, если действие разрешено сейчас. */
  take(): boolean;
}

/** Ведро токенов: до `capacity` действий подряд, затем `refillPerSecond` в секунду. */
export function createRateLimiter(options: {
  capacity: number;
  refillPerSecond: number;
  now?: () => number;
}): RateLimiter {
  const now = options.now ?? Date.now;
  let tokens = options.capacity;
  let updated = now();

  return {
    take() {
      const time = now();
      tokens = Math.min(
        options.capacity,
        tokens + ((time - updated) / 1000) * options.refillPerSecond,
      );
      updated = time;
      if (tokens < 1) return false;
      tokens -= 1;
      return true;
    },
  };
}
