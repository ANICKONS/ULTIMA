import { describe, expect, it } from 'vitest';
import { runProcess } from './process';

const node = process.execPath;

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitFor(condition: () => boolean, timeoutMs = 5000): Promise<void> {
  const started = Date.now();
  while (!condition()) {
    if (Date.now() - started > timeoutMs) throw new Error('Timed out waiting for condition');
    await new Promise((done) => setTimeout(done, 50));
  }
}

describe('runProcess', () => {
  it('возвращает код выхода и вывод', async () => {
    const result = await runProcess(node, [
      '-e',
      'console.log("привет"); console.error("warn"); process.exit(3)',
    ]);
    expect(result.exitCode).toBe(3);
    expect(result.stdout.trim()).toBe('привет');
    expect(result.stderr.trim()).toBe('warn');
  });

  it('передаёт аргументы без shell: спецсимволы не исполняются', async () => {
    const result = await runProcess(node, [
      '-e',
      'console.log(process.argv[1])',
      'a & echo hacked | b',
    ]);
    expect(result.stdout.trim()).toBe('a & echo hacked | b');
  });

  it('нет программы — TOOL_MISSING', async () => {
    await expect(runProcess('C:\\no\\such\\tool.exe', [])).rejects.toMatchObject({
      code: 'TOOL_MISSING',
    });
  });

  it('таймаут — TOOL_TIMEOUT, процесс убит', async () => {
    let pid = 0;
    await expect(
      runProcess(node, ['-e', 'setInterval(() => {}, 1000)'], {
        timeoutMs: 300,
        onSpawn: (value) => {
          pid = value;
        },
      }),
    ).rejects.toMatchObject({ code: 'TOOL_TIMEOUT' });
    await waitFor(() => !isAlive(pid));
  });

  it('отмена убивает процесс вместе с дочерним (дерево процессов)', async () => {
    const script = `
      const { spawn } = require('node:child_process');
      const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
      console.log('grandchild ' + child.pid);
      setInterval(() => {}, 1000);
    `;
    const controller = new AbortController();
    let pid = 0;
    let grandchild = 0;

    const run = runProcess(node, ['-e', script], {
      signal: controller.signal,
      onSpawn: (value) => {
        pid = value;
      },
      onStdout: (text) => {
        const match = /grandchild (\d+)/.exec(text);
        if (match?.[1] !== undefined) grandchild = Number(match[1]);
      },
    });

    await waitFor(() => grandchild !== 0);
    expect(isAlive(pid)).toBe(true);
    expect(isAlive(grandchild)).toBe(true);

    controller.abort();
    await expect(run).rejects.toMatchObject({ code: 'ABORTED' });
    await waitFor(() => !isAlive(pid) && !isAlive(grandchild));
  });

  it('уже отменённый сигнал — процесс не запускается', async () => {
    const controller = new AbortController();
    controller.abort();
    let spawned = false;
    await expect(
      runProcess(node, ['-e', ''], {
        signal: controller.signal,
        onSpawn: () => {
          spawned = true;
        },
      }),
    ).rejects.toMatchObject({ code: 'ABORTED' });
    expect(spawned).toBe(false);
  });

  it('слишком большой вывод — TOOL_FAILED, процесс остановлен', async () => {
    await expect(
      runProcess(node, ['-e', 'setInterval(() => process.stdout.write("x".repeat(65536)), 1)'], {
        maxOutputBytes: 256 * 1024,
      }),
    ).rejects.toMatchObject({ code: 'TOOL_FAILED' });
  });
});
