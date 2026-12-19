import { AppError } from './errors';

/** Долгая операция с `opId`, который знает frontend: её можно отменить через `op:cancel`. */
export interface Operation {
  readonly opId: string;
  readonly signal: AbortSignal;
  end(): void;
}

export class OperationRegistry {
  private readonly active = new Map<string, AbortController>();

  begin(opId: string): Operation {
    if (this.active.has(opId)) {
      throw new AppError('CONFLICT', 'Operation is already running', { opId });
    }
    const controller = new AbortController();
    this.active.set(opId, controller);
    return {
      opId,
      signal: controller.signal,
      end: () => {
        if (this.active.get(opId) === controller) this.active.delete(opId);
      },
    };
  }

  /** `true`, если операция шла и получила сигнал отмены. */
  cancel(opId: string): boolean {
    const controller = this.active.get(opId);
    if (controller === undefined) return false;
    controller.abort();
    return true;
  }

  get size(): number {
    return this.active.size;
  }
}
