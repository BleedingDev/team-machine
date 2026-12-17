import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export function sqliteTestDir() {
  // the Linux runner's /tmp shares the build disk. keep SQLite files off its fsync queue.
  const base = process.platform === 'linux' && process.env.GITHUB_ACTIONS === 'true' ? '/dev/shm' : tmpdir()
  return mkdtempDisposableSync(join(base, 'tm-sqlite-'))
}
