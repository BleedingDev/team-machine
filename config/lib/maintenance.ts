import { dlopen } from 'bun:ffi'
import { closeSync, fstatSync, lstatSync, openSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const { symbols: { flock } } = dlopen(
  process.platform === 'darwin' ? '/usr/lib/libSystem.B.dylib' : 'libc.so.6',
  { flock: { args: ['i32', 'i32'], returns: 'i32' } },
)

export function lock(path: string, wait = false): number | undefined {
  const fd = openSync(path, 'a', 0o600)
  if (flock(fd, wait ? 2 : 2 | 4) === 0) return fd
  closeSync(fd)
}

// a remote-shell transfer or a linux drain below its alert threshold marks its whole volume turn
// with `worktree-delete.urgent.<pid>` holding `transfer` or `drain`.
export function turnWaiting(stateDir: string, kind: 'transfer' | 'drain') {
  const prefix = 'worktree-delete.urgent.'
  return readdirSync(stateDir).some(name => {
    if (!name.startsWith(prefix)) return false
    try {
      process.kill(Number(name.slice(prefix.length)), 0)
      return readFileSync(join(stateDir, name), 'utf8') === kind
    } catch {
      return false
    }
  })
}

export function requireMaintenanceLock(stateDir: string) {
  const fd = Number(process.env.TM_MAINTENANCE_FD)
  if (!Number.isInteger(fd) || fd < 3) throw Error('cleanup requires maintenance admission')
  const held = fstatSync(fd, { bigint: true })
  const expected = lstatSync(join(stateDir, 'maintenance-volume.lock'), { bigint: true })
  if (held.dev !== expected.dev || held.ino !== expected.ino || flock(fd, 2 | 4) !== 0) {
    throw Error('maintenance lock mismatch')
  }
}
