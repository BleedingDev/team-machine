import { dlopen } from 'bun:ffi'
import { closeSync, fstatSync, lstatSync, openSync } from 'node:fs'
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

export function requireMaintenanceLock(stateDir: string) {
  const fd = Number(process.env.TM_MAINTENANCE_FD)
  if (!Number.isInteger(fd) || fd < 3) throw Error('cleanup requires maintenance admission')
  const held = fstatSync(fd, { bigint: true })
  const expected = lstatSync(join(stateDir, 'maintenance-volume.lock'), { bigint: true })
  if (held.dev !== expected.dev || held.ino !== expected.ino || flock(fd, 2 | 4) !== 0) {
    throw Error('maintenance lock mismatch')
  }
}
