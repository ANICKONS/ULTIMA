import { AppError } from '../errors.js'

const STEP_MS = 100
/** Share of the ~3 s run per phase. Download reports bytes, the rest are indeterminate. */
const PHASES = [
  { phase: 'download', steps: 20 },
  { phase: 'verify', steps: 3 },
  { phase: 'extract', steps: 4 },
  { phase: 'install', steps: 3 },
]

const wait = (ms, signal) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(new AppError('ABORTED', 'Installation cancelled'))
    }, { once: true })
  })

/**
 * Simulates a tool install, emitting `tools:progress` like the backend does.
 * @param {{ gameId: string, tool: { id: string, sizeBytes: number }, emit: (event: string, payload: unknown) => void, signal: AbortSignal }} options
 */
export async function simulateInstall({ gameId, tool, emit, signal }) {
  for (const { phase, steps } of PHASES) {
    for (let step = 1; step <= steps; step += 1) {
      await wait(STEP_MS, signal)
      const total = phase === 'download' ? tool.sizeBytes : 0
      const received = phase === 'download' ? Math.round((tool.sizeBytes * step) / steps) : 0
      emit('tools:progress', { gameId, toolId: tool.id, phase, received, total })
    }
  }
}
