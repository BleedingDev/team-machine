import { dlopen } from 'bun:ffi'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  closeSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync,
  rmSync, statfsSync, statSync, writeFileSync,
} from 'node:fs'
import { hostname, tmpdir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import type { HookReply, HookScriptInput } from 'team-machine'

const hour = 3600
const repoMinutes = 10
const gib = 1024 ** 3
const alertAfter = 24 * hour
const looseBatch = 6700
const volumeLock = '{state}/maintenance-volume-{device}.lock'
const stampPrefix = 'team-machine.maintenanceLastRun.'
const heavyAttempt = 'team-machine.maintenanceLastAttempt.heavy'
const fetchNegotiation = 'fetch.negotiationAlgorithm'
const temporaryRefs = 'refs/full-clone-tmp/'
const repoKeys = ['maintenance.repo', 'team-machine.maintenanceRepo']
const gitEnv = { ...process.env, GIT_NO_LAZY_FETCH: '1' }
const falseValue = /^(false|no|off|0)?$/i

const { symbols: { flock } } = dlopen(
  process.platform === 'darwin' ? '/usr/lib/libSystem.B.dylib' : 'libc.so.6',
  { flock: { args: ['i32', 'i32'], returns: 'i32' } },
)

function lock(path: string, wait = false): number | undefined {
  const fd = openSync(path, 'a', 0o600)
  if (flock(fd, wait ? 2 : 2 | 4) === 0) return fd
  closeSync(fd)
}

type Result = {
  operations: string[]
  issue?: string
  lastHourly?: number
  lastDaily?: number
  packs?: number
  loose?: number
}

function git(repo: string, args: string[], locks: number[] = [], absent = false, input?: string): string {
  const argv = ['-C', repo, '-c', 'pack.useBitmaps=false', ...args]
  const result = spawnSync('git', argv, {
    env: gitEnv, encoding: 'utf8', maxBuffer: 16 * 1024 ** 2, input,
    stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe', ...locks],
  })
  if (result.error) throw result.error
  if (result.status === 0 || (absent && result.status === 1 && !result.stderr)) return result.stdout
  throw new Error(result.stderr.trim().split('\n').slice(-3).join(' ') || `git ${args[0]} exited ${result.status ?? result.signal}`)
}

function pruneTemporaryRefs(run: (args: string[], input?: string) => string, entries: [string, string][]): number {
  for (const [key, refspec] of entries) {
    if (!key.startsWith('remote.') || !key.endsWith('.fetch')) continue
    const destination = refspec.split(':')[1]
    if (destination === undefined) continue
    const prefix = destination.split('*')[0]!
    if (prefix.startsWith(temporaryRefs) || (prefix !== destination && temporaryRefs.startsWith(prefix))) return 0
  }
  const list = (prefixes: string[]) => new Map(run(['for-each-ref', '--format=%(refname) %(objectname) %(symref)', ...prefixes])
    .trimEnd().split('\n').flatMap<[string, string]>(row => {
      const [ref, oid, symref] = row.split(' ')
      return ref && oid && !symref && !ref.includes('\ufffd') ? [[ref, oid]] : []
    }))
  const scratch = list([temporaryRefs.slice(0, -1)])
  if (!scratch.size) return 0
  const prefixes = new Set<string>()
  for (const ref of scratch.keys()) prefixes.add(`refs/${ref.slice(temporaryRefs.length).split('/')[0]}`)
  const live = list([...prefixes])
  const transaction: string[] = []
  for (const [ref, oid] of scratch) {
    if (!ref.startsWith(temporaryRefs)) continue
    const peer = `refs/${ref.slice(temporaryRefs.length)}`
    if (peer.startsWith(temporaryRefs) || live.get(peer) !== oid) continue
    transaction.push(`verify ${peer} ${oid}\ndelete ${ref} ${oid}\n`)
  }
  if (transaction.length) run(['update-ref', '--no-deref', '--stdin'], transaction.join(''))
  return transaction.length
}

function repackArguments(packDir: string, budget: number, names: string[]): string[] | undefined {
  const packs = names.filter(name => name.endsWith('.pack'))
  const groups: { name: string; bytes: number }[][] = [[], []]
  for (const name of packs) {
    const base = join(packDir, name.slice(0, -5))
    if (existsSync(base + '.keep') || existsSync(base + '.mtimes')) continue
    const bytes = statSync(base + '.pack', { throwIfNoEntry: false })?.size
    const index = statSync(base + '.idx', { throwIfNoEntry: false })?.size
    if (bytes === undefined || index === undefined) continue
    groups[Number(existsSync(base + '.promisor'))]!.push({ name, bytes: bytes + index })
  }
  const choices = groups.map(group => group.sort((a, b) => a.bytes - b.bytes))
    .filter(group => group.length >= 2)
    .sort((a, b) => a[0]!.bytes + a[1]!.bytes - b[0]!.bytes - b[1]!.bytes)
  const kept = new Set(packs)
  for (const [index, group] of choices.entries()) {
    const share = budget / (choices.length - index)
    const pair = group[0]!.bytes + group[1]!.bytes
    const limit = pair <= share ? share : budget
    if (pair > limit) continue
    let used = 0
    for (const pack of group) {
      if (used + pack.bytes > limit) break
      used += pack.bytes
      kept.delete(pack.name)
    }
    budget -= used
  }
  if (kept.size === packs.length) return
  return [...kept].map(name => `--keep-pack=${name}`)
}

function maintain(repo: string, stateDir: string, lockDir: string, recoveryFloor: number, waitForVolume: boolean): Result {
  const result: Result = { operations: [] }
  const recordIssue = (issue: string) => {
    result.issue = result.issue ? `${result.issue}; ${issue}` : issue
  }
  const attempt = (action: string, operation: () => void) => {
    try {
      operation()
    } catch (error) {
      recordIssue(`${action}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const hash = (path: string) => createHash('sha256').update(path).digest('hex')
  const claimFd = lock(join(lockDir, `path-${hash(repo)}.lock`))
  if (claimFd === undefined) return { ...result, issue: 'repository busy' }
  const held = [claimFd]
  try {
    const run = (args: string[], input?: string) => git(repo, args, held, false, input)
    const objects = realpathSync(run(['rev-parse', '--path-format=absolute', '--git-path', 'objects']).replace(/\n$/, ''))
    const storeFd = lock(join(lockDir, `store-${hash(objects)}.lock`))
    if (storeFd === undefined) return { ...result, issue: 'object store busy' }
    held.push(storeFd)

    const entries = run(['config', '--null', '--list']).split('\0').filter(Boolean).map((entry): [string, string] => {
      const end = entry.indexOf('\n')
      return end < 0 ? [entry.toLowerCase(), 'true'] : [entry.slice(0, end).toLowerCase(), entry.slice(end + 1)]
    })
    const config = new Map(entries)
    const value = (key: string) => config.get(key.toLowerCase())
    const number = (key: string, fallback = 0) => {
      const n = Number(value(key))
      return Number.isFinite(n) && n >= 0 ? n : fallback
    }
    const tune = (key: string, fallback: number) => number(`team-machine.maintenance${key}`, fallback)
    const now = Math.floor(Date.now() / 1000)
    const last = (period: string) => number(stampPrefix + period)
    const stamp = (key: string) => run(['config', '--local', key, String(now)])
    result.lastHourly = last('hourly')
    result.lastDaily = last('daily')
    for (const path of [join(objects, 'maintenance.lock'), join(dirname(objects), 'gc.pid')]) {
      if (existsSync(path)) return { ...result, issue: `Git lock present at ${path}` }
    }
    if (!recoveryFloor && value(fetchNegotiation) === undefined) {
      run(['config', '--local', fetchNegotiation, 'skipping'])
      result.operations.push('fetch-skipping')
    }

    const packDir = join(objects, 'pack')
    const names = readdirSync(packDir)
    // a converted full clone can still have promisor sidecars on its old packs.
    const partial = value('extensions.partialClone') !== undefined ||
      [...config].some(([key, val]) => /^remote\..+\.promisor$/.test(key) && !falseValue.test(val))
    const hasPromisorPacks = names.some(name => name.endsWith('.promisor'))
    const midx = join(packDir, 'multi-pack-index')
    const chain = join(packDir, 'multi-pack-index.d', 'multi-pack-index-chain')
    const hasIndex = () => existsSync(midx) || existsSync(chain)
    const packLimit = tune('PackTrigger', partial ? 200 : 64)
    const indexEnabled = !falseValue.test(value('core.multiPackIndex') ?? 'true')
    // a partial clone's only index comes from compaction itself.
    const canCompact = indexEnabled && (existsSync(midx) || partial) && !existsSync(chain)
    const batch = tune('RepackBatchBytes', 1024 ** 3)
    const withVolume = (operation: () => void) => {
      const template = value('team-machine.maintenanceVolumeLock') ||
        (recoveryFloor ? volumeLock : undefined)
      if (!template) return operation()
      const device = statSync(objects).dev
      const path = template.replaceAll('{state}', stateDir).replaceAll('{device}', String(device))
      let fd = lock(path)
      if (fd === undefined && waitForVolume) {
        // let the trash drain finish its protected slice before yielding this volume.
        const marker = template === volumeLock
          ? join(stateDir, `worktree-delete-${device}.urgent.${process.pid}`) : undefined
        if (marker) writeFileSync(marker, '', { flag: 'wx', mode: 0o600 })
        try {
          fd = lock(path, true)
        } finally {
          if (marker) rmSync(marker, { force: true })
        }
      }
      waitForVolume = false
      if (fd === undefined) {
        result.issue ??= 'volume lock busy'
        return
      }
      held.push(fd)
      try {
        operation()
      } finally {
        held.pop()
        closeSync(fd)
      }
    }

    // each fetch adds a pack that mostly repeats older ones. index one kind of pack at a time so an ordinary
    // pack never covers a promise, fold the oldest into one pack holding only the copies that index selects,
    // then drop every pack it no longer selects.
    const compact = () => attempt('duplicate pack compaction', () => {
      const write = ['multi-pack-index', 'write', '--no-bitmap']
      let narrowed = false
      const index = (indexes: string[]) => {
        narrowed = true
        run([...write, '--stdin-packs'], indexes.join('\n') + '\n')
      }
      const sidecar = (name: string) => join(packDir, name.slice(0, -4) + '.promisor')
      try {
        for (const promisor of [true, false]) {
          const before = new Set(readdirSync(packDir))
          const indexes = [...before].filter(name => name.endsWith('.idx') && existsSync(sidecar(name)) === promisor)
          if (indexes.length < 2) continue
          index(indexes)
          run(['multi-pack-index', 'verify'])
          run(['-c', 'pack.threads=2', '-c', 'pack.windowMemory=256m', 'multi-pack-index', 'repack', `--batch-size=${batch}`])
          const folded = readdirSync(packDir).filter(name => name.endsWith('.idx') && !before.has(name) && !existsSync(sidecar(name)))
          if (promisor) {
            if (folded.length > 1) throw new Error('another pack arrived while promisor packs were folded')
            for (const name of folded) writeFileSync(sidecar(name), '')
          }
          // the fold reindexed every pack; expire against this kind alone.
          index([...indexes, ...folded])
          run(['multi-pack-index', 'expire'])
        }
        stamp(stampPrefix + 'compact')
        result.operations.push('compact')
      } finally {
        if (narrowed) run(write)
      }
    })
    if (recoveryFloor) {
      // recovery only needs the pack directory, not a walk of all loose objects.
      result.packs = names.filter(name => name.endsWith('.pack')).length
      if (canCompact && freeGiB(objects) < recoveryFloor) withVolume(compact)
      return result
    }
    const count = Object.fromEntries(run(['count-objects', '-v']).trim().split('\n').map(line => line.split(': ', 2)))
    const packs = Number(count.packs)
    const loose = Number(count.count)
    const looseBytes = Number(count.size) * 1024
    if (![packs, loose, looseBytes].every(n => Number.isFinite(n) && n >= 0)) throw new Error('Git object counts unavailable')
    result.packs = packs
    result.loose = loose
    const base = [
      '-c', `maintenance.strategy=${value('maintenance.strategy') ?? 'incremental'}`,
      '-c', 'maintenance.prefetch.enabled=false',
      '-c', 'maintenance.incremental-repack.enabled=false',
      '-c', 'pack.threads=2', '-c', 'pack.windowMemory=256m',
    ]
    if (partial || hasPromisorPacks) base.push('-c', 'maintenance.gc.enabled=false')
    if (partial) base.push('-c', 'maintenance.commit-graph.enabled=false')
    const maintenance = (args: string[], overrides: string[] = []) => run([...base, ...overrides, 'maintenance', 'run', '--no-detach', ...args])
    const heavy = now - last('weekly') >= 7 * 24 * hour ? 'weekly' : 'daily'
    const retryDue = now - number(heavyAttempt) >= tune('HeavyRetrySecs', 6 * hour)
    const heavyDue = retryDue && (heavy === 'weekly' || now - last('daily') >= 24 * hour)
    const packBacklog = packs > packLimit && !(partial && hasIndex())
    const looseBacklog = loose > looseBatch
    const indexEligible = !partial && packs > 1 && indexEnabled
    const hourlyDue = now - result.lastHourly >= hour - 60
    const age = (name: string) => now - (statSync(join(packDir, name), { throwIfNoEntry: false })?.mtimeMs ?? 0) / 1000
    const arrived = names.filter(name => name.endsWith('.pack') && age(name) < now - last('compact')).length
    const compactDue = canCompact && (heavyDue || arrived >= 8)
    if (compactDue || packBacklog || looseBacklog || (indexEligible && (!hasIndex() || heavyDue))) {
      withVolume(() => {
        const { bsize, bavail } = statfsSync(objects)
        const reserve = tune('ReserveMultiplier', 1) || 1
        const free = Math.floor(bsize * bavail / reserve)
        const budget = Math.min(batch, free) - looseBytes
        const keep = packBacklog && budget > 0 ? repackArguments(packDir, budget, names) : undefined
        if (compactDue) compact()
        attempt('packing', () => {
          if (keep && !(partial && hasIndex())) {
            run([...base, 'repack', '--geometric=2', '-d', '-l', '--no-pack-kept-objects', '--no-write-bitmap-index', '--no-write-midx', ...keep])
            result.operations.push('repack')
          } else if (looseBacklog && free > looseBytes) {
            maintenance(['--task=loose-objects'], ['-c', `maintenance.loose-objects.batchSize=${looseBatch}`])
            result.operations.push('pack-loose')
          } else if ((packBacklog && !(partial && hasIndex())) || looseBacklog) {
            result.issue = 'packing deferred because the free-space or batch limit was reached'
          }
        })
        // index finalized pack names; geometric repack's integrated writer has indexed temporary names.
        if (indexEligible && (!hasIndex() || heavyDue || result.operations.includes('repack'))) {
          attempt('midx', () => {
            run(['multi-pack-index', 'write', '--no-bitmap'])
            result.operations.push('midx')
          })
        }
      })
    }

    if (hourlyDue) {
      // a killed fetch leaves its partial pack behind, and these clones run no gc to collect it.
      for (const name of names) if (name.startsWith('tmp_pack_') && age(name) > 24 * hour) rmSync(join(packDir, name), { force: true })
      attempt('temporary refs', () => {
        const pruned = pruneTemporaryRefs(run, entries)
        if (pruned) result.operations.push(`pruned ${pruned} full-clone temporary refs`)
      })
      maintenance(['--schedule=hourly'], [
        '-c', 'maintenance.pack-refs.enabled=true', '-c', 'maintenance.pack-refs.schedule=hourly',
      ])
      if (partial) run(['commit-graph', 'write', '--reachable', '--split', '--no-changed-paths'])
      stamp(stampPrefix + 'hourly')
      result.lastHourly = now
      result.operations.push('hourly')
    }

    if (heavyDue) {
      withVolume(() => {
        stamp(heavyAttempt)
        maintenance([`--schedule=${heavy}`], ['-c', 'maintenance.pack-refs.enabled=false'])
        stamp(stampPrefix + heavy)
        if (heavy === 'weekly') stamp(stampPrefix + 'daily')
        result.lastDaily = now
        result.operations.push(heavy)
      })
    }
  } catch (error) {
    recordIssue(error instanceof Error ? error.message : String(error))
  } finally {
    for (const fd of held.reverse()) closeSync(fd)
  }
  return result
}

function freeGiB(path: string) {
  const { bsize, bavail } = statfsSync(path)
  return bsize * bavail / gib
}

type Admission = 'heavy' | 'quiet' | 'git-maintenance'
type WindowResult = Result & { quietBlocked?: boolean }

function runInWindow(
  repo: string, stateDir: string, lockDir: string, buildFloor: number, admission: Admission, missedPass: boolean,
): Promise<WindowResult> {
  let recoveryFloor = 0
  try {
    if (buildFloor > 0 && freeGiB(repo) < buildFloor) recoveryFloor = buildFloor
  } catch {
    // the ordinary worker reports inaccessible repositories.
  }
  const kind = admission === 'quiet' ? 'quiet' : 'heavy'
  return new Promise(resolve => {
    // the window's direct child stays interruptible even if the worker blocks in storage i/o.
    const child = spawn('tm', [
      'window', 'run', kind, ...(kind === 'heavy' ? ['--narrow', '--cores', '1', '--max', `${repoMinutes}m`] : []),
      '--local', '--timeout', '30s',
      ...(kind === 'heavy' && (recoveryFloor || admission === 'git-maintenance') ? ['--profile', 'git-maintenance'] : []),
      '--', '/bin/sh', '-c', '"$@" & wait "$!"', 'maintenance',
      process.execPath, '--no-env-file', import.meta.path, repo, stateDir, lockDir, String(recoveryFloor),
      // an admission refusal can replace the lock error before the next worker runs.
      ...(missedPass && kind === 'heavy' && !recoveryFloor ? ['wait-volume'] : []),
    ], {
      env: { ...process.env, TM_HOME: stateDir },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let out = ''
    let err = ''
    child.stdout.setEncoding('utf8').on('data', (data: string) => { out = (out + data).slice(-8192) })
    child.stderr.setEncoding('utf8').on('data', (data: string) => { err = (err + data).slice(-8192) })
    const timer = setTimeout(() => {
      child.kill('SIGTERM')
      child.stdout.destroy()
      child.stderr.destroy()
      child.unref()
      resolve({ operations: [], issue: 'repository exceeded its maintenance window' })
    }, (repoMinutes * 60 + 60) * 1000)
    child.on('error', error => {
      clearTimeout(timer)
      resolve({ operations: [], issue: error.message })
    })
    child.on('close', code => {
      clearTimeout(timer)
      if (code === 0) {
        try {
          resolve(JSON.parse(out) as Result)
          return
        } catch {
          resolve({ operations: [], issue: 'maintenance worker returned an invalid result' })
          return
        }
      }
      const lines = err.trim().split('\n')
      const refusal = lines.findLast(line => line.startsWith(`[tm window] ${kind} refused`) || line.startsWith(`[tm window] ${kind} host ineligible:`))
      if (code === 75 || refusal) {
        const prefix = `[tm window] waiting for ${kind}: `
        const blocked = refusal ?? lines.findLast(line => line.startsWith(prefix) && !line.startsWith(prefix + 'admission deadline reached'))
        // quiet CPU samples carry executable names; other holder labels can contain arguments.
        const [, cause, detail] = blocked?.split(': ', 3) ?? []
        const reason = cause?.startsWith('waiting for quiet host; outside-tree processes ') && detail?.startsWith('pid ')
          ? detail.replace(/(pid \d+ \d+% )[^;]*\//g, '$1').slice(0, 240)
          : cause?.replace(/ \((pid \d+|[\w-]+)$/, ' [$1]').slice(0, 240)
        const quietBlocked = kind === 'quiet' ||
          /^(an earlier quiet request goes first|a quiet window is held|quiet windows are held)\b/.test(cause ?? '')
        resolve({ operations: [], quietBlocked, issue: `${kind} window unavailable${reason ? ` (${reason})` : ''}` })
        return
      }
      const detail = lines.findLast(line => !line.startsWith('[tm window]'))
      resolve({ operations: [], issue: detail || `maintenance window exited ${code}` })
    })
  })
}

type Miss = { since: number; alerted: boolean }
type RepoState = Result & { repo: string; missed?: Miss }
type PassState = { observedAt: number; repos: RepoState[] }

// only count missing siblings under a populated parent, so disconnected volumes survive.
function deletedCheckouts() {
  const populated = new Map<string, boolean>()
  return (repo: string) => {
    if (!isAbsolute(repo)) return false
    try {
      if (lstatSync(repo, { throwIfNoEntry: false })) return false
      const parent = dirname(repo)
      if (!populated.has(parent)) populated.set(parent, existsSync(parent) && readdirSync(parent).length > 0)
      return populated.get(parent) === true
    } catch {
      return false
    }
  }
}

function pruneRootCommits(stateDir: string, deleted: (repo: string) => boolean) {
  const file = join(stateDir, 'cache', 'root-commits.json')
  const before = lstatSync(file, { bigint: true, throwIfNoEntry: false })
  if (!before?.isFile()) return
  let entries: Record<string, unknown>
  try {
    // preserve the exact u64 birth times in git.rs checkout identities.
    const { rawJSON } = JSON as JSON & { rawJSON(source: string): unknown }
    entries = JSON.parse(readFileSync(file, 'utf8'), (_, value, context?: { source: string }) =>
      typeof value === 'number' && !Number.isSafeInteger(value) ? rawJSON(context!.source) : value)
  } catch {
    return
  }
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return
  const temp = realpathSync(tmpdir()) + '/'
  const stale = Object.keys(entries).filter(repo => {
    // tempfile drops the whole fixture, including the parent of nested checkouts.
    const path = process.platform === 'darwin' && repo.startsWith('/var/') ? '/private' + repo : repo
    if (path.startsWith(temp)) {
      const fixture = path.slice(temp.length).split('/', 1)[0]!
      if (/^\.tmp[a-zA-Z0-9]{6}$/.test(fixture)) return deleted(temp + fixture)
    }
    return /\/(?:\.worktrees|worktrees|builders|beast-work|\.scratch|\.deploy|\.beast-gate)\//.test(repo) && deleted(repo)
  })
  if (!stale.length) return
  for (const repo of stale) delete entries[repo]
  const temporary = file + '.' + crypto.randomUUID() + '.tmp'
  writeFileSync(temporary, JSON.stringify(entries), { mode: 0o600, flag: 'wx' })
  // git.rs atomically replaces this cache on a miss. defer if another writer won.
  const current = lstatSync(file, { bigint: true, throwIfNoEntry: false })
  if (current?.ino === before.ino && current.mtimeNs === before.mtimeNs) renameSync(temporary, file)
  else rmSync(temporary)
}

export default async function run({ ctx, args }: HookScriptInput): Promise<HookReply> {
  const lockDir = join(ctx.stateDir, 'git-maintenance', 'script-locks')
  mkdirSync(lockDir, { recursive: true })
  const fd = lock(join(lockDir, 'pass.lock'))
  if (fd === undefined) return { deferred: true }
  try {
    const retry = args[1] === 'missed'
    const registered = (key: string) =>
      git(ctx.loginHome, ['config', '--global', '--null', '--get-all', key], [], true).split('\0').filter(Boolean)
    const missing = deletedCheckouts()
    const deleted = retry ? [] : registered('maintenance.repo').filter(missing)
    if (!retry) {
      try {
        pruneRootCommits(ctx.stateDir, missing)
      } catch (error) {
        console.warn('git root cache cleanup failed', error)
      }
    }
    for (const repo of deleted) git(ctx.loginHome, ['config', '--global', '--fixed-value', '--unset-all', 'maintenance.repo', repo])
    const repos = new Set(repoKeys.flatMap(registered).filter(repo => !deleted.includes(repo)))
    const stateFile = join(ctx.stateDir, 'git-maintenance', 'last-pass.json')
    const previous: PassState | undefined = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : undefined
    const history = new Map(previous?.repos.map(row => [row.repo, row]))
    const missedSince = (repo: string) => history.get(repo)?.missed?.since ?? Number.MAX_SAFE_INTEGER
    const rows: RepoState[] = []
    const messages = []
    let buildFloor = 0
    let admission: Admission = 'heavy'
    const policy = spawnSync('tm', ['machine', 'policy', '--json'], { encoding: 'utf8' })
    if (policy.status === 0) {
      try {
        const { minimum_free_disk_gib, heavy_windows, quiet } = JSON.parse(policy.stdout)
        if (heavy_windows === 0) admission = quiet === false ? 'git-maintenance' : 'quiet'
        if (typeof minimum_free_disk_gib === 'number' && Number.isFinite(minimum_free_disk_gib)) buildFloor = minimum_free_disk_gib
      } catch {}
    }
    let deferred: Result | undefined
    for (const repo of [...repos].sort((a, b) => missedSince(a) - missedSince(b))) {
      const prior = history.get(repo)
      if (retry && !prior?.missed) continue
      const { quietBlocked, ...result }: WindowResult = isAbsolute(repo)
        ? deferred ?? await runInWindow(repo, ctx.stateDir, lockDir, buildFloor, admission, !!prior?.missed)
        : { operations: [], issue: 'repository registration must be an absolute path' }
      // one quiet request can block every clone, including those asking for a heavy window.
      if (quietBlocked) deferred = { operations: [], issue: `deferred: ${result.issue}` }
      const row: RepoState = { repo, lastHourly: prior?.lastHourly, lastDaily: prior?.lastDaily, ...result }
      rows.push(row)
      if (retry) history.set(repo, row)
      const now = Math.floor(Date.now() / 1000)
      const overdue = row.lastDaily && now - row.lastDaily >= 24 * hour + alertAfter
      // hourly maintenance can succeed while the volume lock blocks packing.
      if (!overdue && result.lastDaily !== 0 && !result.issue) continue
      const episode = prior?.missed ?? { since: now, alerted: false }
      const hourlyOverdue = row.lastHourly && now - row.lastHourly >= alertAfter
      if (args[0] && !episode.alerted && (overdue || hourlyOverdue || now - episode.since >= alertAfter)) {
        const reason = result.issue ?? 'A daily run is overdue.'
        messages.push({ to: args[0], text: `Git maintenance missed runs on ${hostname()} for ${repo}. ${reason}` })
        episode.alerted = true
      }
      row.missed = episode
    }
    if (retry && !rows.length) return { output: '[]', messages }
    const temporary = stateFile + '.tmp'
    // a targeted retry must not advance the time of the last full pass.
    const state: PassState = retry && previous
      ? { ...previous, repos: [...history.values()] }
      : { observedAt: Date.now(), repos: rows }
    writeFileSync(temporary, JSON.stringify(state), { mode: 0o600 })
    renameSync(temporary, stateFile)
    return { output: JSON.stringify(rows), messages }
  } finally {
    closeSync(fd)
  }
}

if (import.meta.main) {
  const [repo, stateDir, lockDir, recoveryFloor = '0', mode] = process.argv.slice(2)
  if (!repo || !stateDir || !lockDir) throw new Error('start this script through its scheduled hook')
  const floor = Number(recoveryFloor)
  if (!Number.isFinite(floor) || floor < 0) throw new Error('invalid recovery disk floor')
  console.log(JSON.stringify(maintain(repo, stateDir, lockDir, floor, mode === 'wait-volume')))
}
