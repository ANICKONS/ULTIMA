// Запущен ли процесс по имени образа (`bg3.exe`): `tasklist` есть в любой Windows.
import { runProcess } from './process';

export async function isProcessRunning(images: readonly string[]): Promise<boolean> {
  if (process.platform !== 'win32' || images.length === 0) return false;
  const result = await runProcess('tasklist', ['/FO', 'CSV', '/NH'], { timeoutMs: 15_000 });
  const running = new Set(
    result.stdout
      .split(/\r?\n/)
      .map((line) => /^"([^"]+)"/.exec(line)?.[1]?.toLowerCase())
      .filter((name): name is string => name !== undefined),
  );
  return images.some((image) => running.has(image.toLowerCase()));
}
