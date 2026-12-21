import type { StandingScript } from 'team-machine'
import { randomUUID } from 'node:crypto'
import { rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join, normalize, sep } from 'node:path'

const second = 1_000
const minute = 60 * second
const probeLimit = 3 * second
const cadence = 15 * second

type StalledVolume = { path: string; first_seen_ms: number }
type Policy = {
  label: string
  storage_mounts: string[]
  heavy_data_dir: string | null
  worktree_root: string | null
}
type Window = { kind?: string; unavailable?: boolean }
type Windows = { grants: Window[]; pending: Window[] }
type Probe = { started: number; settled: Promise<number>; elapsed?: number; ok?: boolean }
type ConsentEpisode = { since: number; evidence: string }
type DiskWaitSample = {
  at: number
  diskWait?: Record<string, { cleanupSamples: Record<string, number>; gitSamples: Record<string, number> }>
}

const under = (path: string, root: string) => path === root || path.startsWith(root.endsWith(sep) ? root : root + sep)
const expiry = /^watchdog expired for approval entry .* \(kTCCServiceSystemPolicyRemovableVolumes, pid (\d+)\)$/
const predicate = `senderImagePath ENDSWITH "/Sandbox" AND eventMessage BEGINSWITH "watchdog expired for approval entry" AND eventMessage CONTAINS "kTCCServiceSystemPolicyRemovableVolumes"`

async function command(argv: string[], timeout = 5 * second): Promise<string> {
  const child = Bun.spawn(argv, { stdout: 'pipe', stderr: 'pipe', timeout, killSignal: 'SIGKILL' })
  const [code, text, error] = await Promise.all([child.exited, child.stdout.text(), child.stderr.text()])
  if (code !== 0) throw new Error(`${argv[0]} ${argv[1]} failed (${code}): ${error.trim()}`)
  return text
}

async function mountedPaths(platform: string): Promise<string[]> {
  if (platform === 'linux') {
    const text = await Bun.file('/proc/self/mountinfo').text()
    return text.trimEnd().split('\n').map((line) => {
      const mount = line.split(' ')[4]
      if (mount === undefined) throw new Error('missing mount path in /proc/self/mountinfo')
      return mount.replace(/\\([0-7]{3})/g, (_, octal) => String.fromCharCode(parseInt(octal, 8)))
    })
  }
  const text = await command(['/sbin/mount'])
  return text.split('\n').flatMap((line) => {
    const mount = / on (.+) \([^)]*\)$/.exec(line)?.[1]
    return mount === undefined ? [] : [mount]
  })
}

// an uninterruptible open can outlive a timeout, so keep one child per path
// until it exits. admit again only after a fresh, fast write and directory read.
function startProbe(path: string, required: string | undefined, mounts: string[]): Probe {
  const started = Date.now()
  const start = performance.now()
  const child = Bun.spawn([process.execPath, '--no-env-file', '-e', `
    import { closeSync, openSync, opendirSync, realpathSync, statSync, unlinkSync } from 'node:fs'
    import { dirname, join } from 'node:path'
    const [path, required, probe] = Bun.argv.slice(1)
    if (required) {
      const mounts = await new Response(Bun.stdin.stream()).json()
      if (!mounts.includes(realpathSync(required))) process.exit(1)
    }
    let dir = path
    while (true) {
      try {
        if (!statSync(dir).isDirectory()) process.exit(1)
        break
      } catch (error) {
        const parent = dirname(dir)
        if (error.code !== 'ENOENT' || parent === dir) throw error
        dir = parent
      }
    }
    const file = join(dir, probe)
    closeSync(openSync(file, 'wx', 0o600))
    unlinkSync(file)
    const directory = opendirSync(dir)
    try { directory.readSync() } finally { directory.closeSync() }
  `, path, required ?? '', `.tm-stall-probe-${randomUUID()}`], {
    stdin: new Blob([JSON.stringify(mounts)]),
    stdout: 'ignore',
    stderr: 'ignore',
  })
  const probe: Probe = {
    started,
    settled: child.exited.then((code) => {
      probe.ok = code === 0
      probe.elapsed = performance.now() - start
      return code
    }),
  }
  return probe
}

function consentExpiries(text: string): Map<number, number> | undefined {
  const byPid = new Map<number, number>()
  let complete = false
  for (const line of text.trimEnd().split('\n')) {
    const row = JSON.parse(line) as { finished?: unknown; eventMessage?: string }
    if ('finished' in row) complete = true
    const match = expiry.exec(row.eventMessage ?? '')
    if (match) {
      const pid = Number(match[1])
      byPid.set(pid, (byPid.get(pid) ?? 0) + 1)
    }
  }
  return complete ? byPid : undefined
}

export default (async ({ ctx, events, state }, recovered?: (paths: StalledVolume[]) => void, lost?: (mount: string) => void, returned?: (mount: string) => void) => {
  const report = join(ctx.stateDir, 'stalled-volumes.json')
  const temp = `${report}.${process.pid}.tmp`
  const reports = Bun.file(report)
  let saved = await reports.exists() ? await reports.text() : '[]'
  let stalls = new Map<string, number>()
  try {
    const previous = JSON.parse(saved) as StalledVolume[]
    stalls = new Map(previous.filter(({ path, first_seen_ms }) =>
      typeof path === 'string' && isAbsolute(path) && Number.isSafeInteger(first_seen_ms),
    ).map(({ path, first_seen_ms }) => [path, first_seen_ms]))
  } catch (error) {
    console.error('Reading stalled volumes', error)
  }
  const probes = new Map<string, Probe>()
  const darwin = ctx.platform === 'darwin'
  const diskWait = Bun.file(join(ctx.loginHome, '.team-machine', 'hog-watch', 'state.json'))
  let control: Probe | undefined
  let nextNotice = 0
  let nextConsent = 0
  let contended = 0
  let clear = 0

  async function publish() {
    const json = JSON.stringify(Array.from(stalls, ([path, first_seen_ms]) => ({ path, first_seen_ms })))
    if (json === saved) return
    await writeFile(temp, json, { mode: 0o600 })
    await rename(temp, report)
    saved = json
  }

  async function blockedMounts(now: number, required: string[]): Promise<string[]> {
    if (!darwin || !required.length || !(await diskWait.exists())) return []
    try {
      const sample = await diskWait.json() as DiskWaitSample
      if (!Number.isFinite(sample.at) || sample.at > now || now - sample.at >= 3 * minute) return []
      return required.filter((path) => {
        const wait = sample.diskWait?.[path]
        return wait && Object.keys(wait.gitSamples).length > 0 &&
          Object.values(wait.cleanupSamples).some((count) => count >= 2)
      })
    } catch (error) {
      console.error('Reading external storage process waits', error)
      return []
    }
  }

  async function alert(label: string, title: string, body: string, severity: 'warn' | 'critical') {
    await command(['tm', 'app', 'alert', '--agents', '--severity', severity, '--title', `${label}: ${title}`, '--', body])
  }

  async function observeConsent(label: string, hostSlow: boolean, now: number) {
    if (now < nextConsent) return
    if (now >= nextConsent + minute) contended = clear = 0
    nextConsent = now + minute
    let requesters: Map<number, number> | undefined
    try {
      if (!hostSlow) requesters = consentExpiries(await command(['/usr/bin/log', 'show', '--last', '1m',
        '--style', 'ndjson', '--predicate', predicate], 20 * second))
    } catch (error) {
      console.error('Reading removable-volume approvals', error)
    }
    if (!requesters) {
      contended = clear = 0
      return
    }
    const count = Array.from(requesters.values()).reduce((total, count) => total + count, 0)
    let episode = state.get<ConsentEpisode>('consent-episode')
    if (count >= 20 && requesters.size >= 3) {
      clear = 0
      contended++
      if (!episode && contended >= 3) {
        const top = [...requesters].sort(([a, ac], [b, bc]) => bc - ac || a - b).slice(0, 8)
        const pids = top.map(([pid, n]) => `${pid} (${n})`).join(', ')
        episode = { since: now, evidence: `${count} expired approvals from ${requesters.size} processes in a minute. Busiest PIDs (expiries): ${pids}.` }
        state.put('consent-episode', episode)
      }
    } else {
      contended = 0
      if (++clear >= 5) {
        state.delete('consent-episode')
        return
      }
    }
    if (!episode) return
    const { since, evidence } = episode
    if (await state.once(`consent:${since}`, () => alert(label, 'removable-volume approvals expiring',
      `A sustained removable-volume approval storm was detected. ${evidence} See docs/removable-volume-access.md.`, 'warn'))) {
      state.prune(now - 30 * 24 * 60 * minute)
    }
  }

  async function sample(): Promise<number> {
    const started = Date.now()
    const policy = JSON.parse(await command(['tm', 'machine', 'policy', '--json'])) as Policy
    const expand = (path: string) => normalize(path.replace(/^~(?=\/|$)/, ctx.ownerHome).replaceAll('$HOME', ctx.ownerHome))
    const required = policy.storage_mounts.map(expand).filter(isAbsolute)
    const targets = new Map(required.map((mount) => [mount, mount]))
    for (const configured of [policy.worktree_root, policy.heavy_data_dir]) {
      if (!configured) continue
      const path = expand(configured)
      if (!isAbsolute(path)) continue
      const mount = required.filter((root) => under(path, root)).sort((a, b) => b.length - a.length)[0]
        ?? (darwin ? /^\/Volumes\/[^/]+/.exec(path)?.[0] : undefined)
      if (mount || !under(path, ctx.loginHome)) targets.set(path, mount ?? '')
    }
    for (const path of stalls.keys()) {
      if (!targets.has(path)) stalls.delete(path)
    }
    await publish()
    if (!stalls.size) state.delete('stall-since')
    if (!targets.size) return minute
    const windows = JSON.parse(await command(['tm', 'machine', 'windows', '--json'])) as Windows
    const quiet = (window: Window) => window.kind === 'quiet' && !window.unavailable
    if (windows.grants.some(quiet)) return cadence
    // a quiet request draining heavy work cannot start yet.
    if (windows.pending.some(quiet) && !windows.grants.some((window) => window.kind === 'heavy')) return cadence

    const needsMounts = [...targets.values()].some(Boolean)
    const mounts = needsMounts ? await mountedPaths(ctx.platform) : []
    if (needsMounts && !mounts.length) throw new Error('empty mount snapshot')
    if (darwin && lost) {
      // only a mount-table transition proves a loss. a slow probe or a missing subdirectory does not.
      const previous = state.get<string[]>('mounted-external') ?? []
      const present = required.filter(path => path.startsWith('/Volumes/') && mounts.includes(path))
      for (const path of previous) {
        if (required.includes(path) && !present.includes(path)) lost(path)
      }
      // a drive that comes back as the same APFS volume proves its loss was transient.
      const ids = state.get<Record<string, string>>('volume-ids') ?? {}
      const check = present.filter(path => !previous.includes(path) || ids[path] === undefined)
      for (const path of check) {
        const id = /Volume UUID:\s+(\S+)/.exec(await command(['/usr/sbin/diskutil', 'info', path]))?.[1]
        if (id === undefined) continue
        if (ids[path] === id) returned?.(path)
        else ids[path] ??= id
      }
      if (check.length) state.put('volume-ids', ids)
      if (previous.length !== present.length || present.some(path => !previous.includes(path))) {
        state.put('mounted-external', present)
      }
    }
    control ??= startProbe(tmpdir(), undefined, [])
    const samples = Array.from(targets, ([path, required]) => {
      const probe = probes.get(path) ?? startProbe(path, required, mounts)
      probes.set(path, probe)
      return { path, probe }
    })
    await Promise.race([Promise.all([control.settled, ...samples.map(({ probe }) => probe.settled)]), Bun.sleep(probeLimit)])
    const hostSlow = control.elapsed === undefined || control.elapsed > probeLimit
    if (control.elapsed !== undefined) control = undefined
    for (const [path, probe] of probes) {
      if (probe.elapsed !== undefined) probes.delete(path)
    }
    const blocked = new Set(await blockedMounts(Date.now(), required))
    const restored: StalledVolume[] = []
    for (const { path, probe } of samples) {
      const late = probe.elapsed === undefined || probe.elapsed > probeLimit
      if (!late && probe.ok && !blocked.has(path)) {
        const first_seen_ms = stalls.get(path)
        if (first_seen_ms !== undefined) {
          stalls.delete(path)
          restored.push({ path, first_seen_ms })
        }
      } else if (blocked.has(path) || !late || !hostSlow) {
        if (!stalls.has(path)) stalls.set(path, probe.started)
      }
    }
    await publish()

    const now = Date.now()
    if (restored.length) {
      // a pass during an outage omits the missing device from live capacity reads.
      if (!stalls.size) void command(['tm', 'machine', 'disk', 'refresh']).catch(error =>
        console.error('Requesting disk inventory after storage recovery', error))
      recovered?.(restored)
    }
    const lasting = [...stalls].filter(([, since]) => now - since >= minute)
    if (!stalls.size) state.delete('stall-since')
    if (lasting.length && now >= nextNotice) {
      nextNotice = now + minute
      const since = state.get<number>('stall-since') ?? Math.min(...lasting.map(([, since]) => since))
      state.put('stall-since', since)
      const paths = lasting.map(([path]) => path).join(', ')
      try {
        await state.once(`stalled:${since}`, () => alert(policy.label, 'external storage unavailable',
          `External storage has been unavailable for at least a minute on ${paths}. The monitor checks for slow creates or directory reads and recurring cleanup I/O waits while Git is blocked. See docs/removable-volume-access.md.`, 'critical'))
      } catch (error) {
        console.error('Sending storage stall notice', error)
      }
      state.prune(now - 30 * 24 * 60 * minute)
    }
    if (darwin) void observeConsent(policy.label, hostSlow, now).catch((error) =>
      console.error('Sending removable-volume consent notice', error))
    return Math.max(0, cadence - (Date.now() - started))
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  async function tick() {
    let delay = cadence
    try {
      delay = await sample()
    } catch (error) {
      console.error('Sampling external storage', error)
    }
    if (!stopped) timer = setTimeout(tick, delay)
  }
  void tick()
  try {
    for await (const _event of events) {
      // standing hooks receive transitions even when their work is timer-driven.
    }
  } finally {
    stopped = true
    clearTimeout(timer)
  }
}) satisfies StandingScript
