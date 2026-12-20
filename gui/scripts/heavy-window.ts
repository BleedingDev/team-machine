import { spawnSync } from 'node:child_process'
import { availableParallelism } from 'node:os'

// an agent's native build reruns itself in a bounded heavy window, so the engine
// build reads TM_EXEC_CPU_CORES instead of taking every core
export function enterHeavyWindow() {
  if (process.env.TM_WINDOW || !process.env.TM_SESSION) return
  const cores = Math.max(2, Math.min(4, Math.floor(availableParallelism() / 3)))
  const admitted = spawnSync(
    'tm',
    ['run', '--here', '--window', 'heavy', '--wait', '--cores', String(cores), '--', process.execPath, ...process.execArgv, ...process.argv.slice(1)],
    { stdio: 'inherit', env: process.env },
  )
  if (admitted.error) throw admitted.error
  process.exit(admitted.status ?? 1)
}
