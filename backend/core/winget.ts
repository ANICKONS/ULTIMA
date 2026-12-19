// Установка пакета через winget (Диспетчер пакетов Windows): .NET для Divine. Пакет —
// из официального источника `winget`, установщик winget сверяет по SHA-256 из манифеста.
// Установщик сред ставит их для всех пользователей: Windows сама спросит права администратора.
// Итог проверяет вызывающий (повторный поиск среды): коды winget бывают «уже установлено».
import { AppError, hasCode } from './errors';
import { runProcess } from './process';

const INSTALL_TIMEOUT_MS = 20 * 60_000;

export async function wingetInstall(
  packageId: string,
  options: { signal?: AbortSignal } = {},
): Promise<{ exitCode: number | null }> {
  if (!/^[A-Za-z0-9.-]{3,100}$/.test(packageId)) {
    throw new AppError('VALIDATION', 'Invalid winget package id', { packageId });
  }
  try {
    const result = await runProcess(
      'winget',
      [
        'install',
        '--id',
        packageId,
        '--exact',
        '--source',
        'winget',
        '--silent',
        '--accept-package-agreements',
        '--accept-source-agreements',
        '--disable-interactivity',
      ],
      {
        timeoutMs: INSTALL_TIMEOUT_MS,
        ...(options.signal === undefined ? {} : { signal: options.signal }),
      },
    );
    return { exitCode: result.exitCode };
  } catch (error) {
    // runProcess: нет такой программы — TOOL_MISSING.
    if (hasCode(error, 'TOOL_MISSING')) {
      throw new AppError('NOT_SUPPORTED', 'winget is not available', { reason: 'no-winget' });
    }
    throw error;
  }
}
