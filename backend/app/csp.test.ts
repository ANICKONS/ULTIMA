import { describe, expect, it } from 'vitest';
import { buildContentSecurityPolicy } from './csp';

const directive = (policy: string, name: string): string | undefined =>
  policy
    .split('; ')
    .find((part) => part.startsWith(`${name} `))
    ?.slice(name.length + 1);

describe('buildContentSecurityPolicy', () => {
  it('в сборке разрешает скрипты только из приложения', () => {
    const policy = buildContentSecurityPolicy(null);

    expect(directive(policy, 'default-src')).toBe("'none'");
    expect(directive(policy, 'script-src')).toBe("'self'");
    expect(directive(policy, 'connect-src')).toBe("'self'");
    expect(directive(policy, 'object-src')).toBe("'none'");
    expect(directive(policy, 'frame-ancestors')).toBe("'none'");
    expect(policy).not.toContain('unsafe-eval');
  });

  it('в разработке добавляет только inline-скрипт и WebSocket dev-сервера', () => {
    const policy = buildContentSecurityPolicy('http://127.0.0.1:5273');

    expect(directive(policy, 'script-src')).toBe("'self' 'unsafe-inline'");
    expect(directive(policy, 'connect-src')).toBe("'self' ws://127.0.0.1:5273");
    expect(policy).not.toContain('unsafe-eval');
  });
});
