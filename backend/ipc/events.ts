import type { WebContents } from 'electron';
import type { EventChannel } from '@shared/ipc/channels';
import { events, type EventPayload } from '@shared/ipc/contract';
import type { Logger } from '../core/log-types';

export interface EventPublisher {
  publish<E extends EventChannel>(event: E, payload: EventPayload<E>): void;
}

export interface EventPublisherOptions {
  /** Окна, которые получают события (обычно одно главное). */
  targets: () => readonly Pick<WebContents, 'send' | 'isDestroyed'>[];
  log: Logger;
  validate: boolean;
}

export function createEventPublisher(options: EventPublisherOptions): EventPublisher {
  return {
    publish(event, payload) {
      if (options.validate) {
        const parsed = events[event].safeParse(payload);
        if (!parsed.success) {
          options.log.error('Invalid event payload', event, parsed.error.issues);
          return;
        }
      }
      for (const target of options.targets()) {
        if (!target.isDestroyed()) target.send(event, payload);
      }
    },
  };
}
