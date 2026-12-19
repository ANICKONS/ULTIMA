// Первое нерешённое дело интеграции («Что сделать» в панели, NextTask.tsx).
import type {
  ComponentDescriptor,
  GameDescriptor,
  IntegrationStatus,
  ToolDescriptor,
} from '@shared/games';

export type IntegrationTask =
  | { kind: 'tool'; tool: ToolDescriptor; update: boolean }
  | { kind: 'path'; invalid: boolean }
  | { kind: 'component'; component: ComponentDescriptor }
  | { kind: 'done' };

/** Первое нерешённое дело интеграции. */
export function nextTask(status: IntegrationStatus, descriptor: GameDescriptor): IntegrationTask {
  for (const tool of descriptor.tools) {
    if (tool.requiredFor === 'optional') continue;
    const state = status.tools.find((item) => item.id === tool.id)?.state ?? 'missing';
    if (state !== 'installed') return { kind: 'tool', tool, update: state === 'update' };
  }
  if (status.gamePath === null || !status.gamePath.valid) {
    return { kind: 'path', invalid: status.gamePath !== null };
  }
  for (const component of descriptor.components) {
    const state = status.components.find((item) => item.id === component.id)?.state;
    if (state !== undefined && state !== 'installed') return { kind: 'component', component };
  }
  return { kind: 'done' };
}

/** Метка строки панели, к которой относится дело (её подсветка и прокрутка). */
export const taskTarget = (task: IntegrationTask): string | null =>
  task.kind === 'tool'
    ? `tool:${task.tool.id}`
    : task.kind === 'path'
      ? 'path'
      : task.kind === 'component'
        ? `component:${task.component.id}`
        : null;
