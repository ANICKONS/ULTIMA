import { AppError } from '../../core/errors';
import type { GameModule } from '../../games/contract';
import type { ToolManager } from './tool-manager';

/** Путь к установленному инструменту игры; устаревший тоже годится. Нет — TOOL_MISSING. */
export async function resolveGameTool(
  tools: ToolManager,
  game: GameModule,
  toolId: string,
): Promise<string> {
  const pkg = game.packages.find((item) => item.id === toolId);
  if (pkg === undefined) throw new AppError('NOT_FOUND', 'Unknown tool', { toolId });
  const status = await tools.status(game.folder, pkg);
  if ((status.state === 'installed' || status.state === 'update') && status.entryPath !== null) {
    return status.entryPath;
  }
  throw new AppError('TOOL_MISSING', 'Tool is not installed', { toolId });
}
