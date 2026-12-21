import { defineRule } from 'team-machine'
export type QuietRunRecord = {
  started_ms: number
  ended_ms: number
}

export type QuietQueueFacts = {
  held: boolean
  pending: number
  oldest_pending_ms?: number
  last_ended_ms?: number
  recent_runs?: QuietRunRecord[]
  heavy_held: number
  local_active_sessions: number
  admission_timeout_ms?: number
}

export type WindowObservation = {
  machine_id: string
  label: string
  load: {
    cores: number
    io_stalled_processes?: number
    quiet_queue?: QuietQueueFacts
  }
}

export type QuietScheduleDecision = {
  decision: 'allow' | 'wait' | 'refuse'
  reason: string
  max_lease_ms?: number
}

export type WindowState = {
  observed_at_ms: number
  machines: WindowObservation[]
}

export type WindowRequest = {
  operation: 'window'
  profile: string | null
  include_quiet?: boolean
  include_governor_recovery?: boolean
  include_session_limit?: boolean
  include_window_limits?: boolean
}

export type WindowActivity = {
  grants: ({ kind?: string } | null)[]
  pending?: ({ kind?: string; quiet_deferred?: boolean; unavailable?: boolean; noise_wait?: boolean } | null)[]
  disk_pressure?: boolean
}

// the governor resumes paused work once a host is this idle
const RECOVERY_IDLE_PERCENT = 20

const DEFAULT_QUIET_MAX_LEASE_MS = 300_000
const QUIET_BATCH_GAP_MS = 90_000
const QUIET_DEBOUNCE_HEADROOM_MS = 10_000

export function quietBatchCooldownMs(pending: number): number {
  if (pending >= 6) return 60_000
  if (pending >= 4) return 180_000
  if (pending >= 2) return 300_000
  return 480_000
}

export function quietDebounceMs(pending: number): number {
  if (pending >= 3) return 15_000
  if (pending === 2) return 25_000
  return 45_000
}

export function decideQuietSchedule(
  nowMs: number,
  queue: QuietQueueFacts | undefined,
): QuietScheduleDecision {
  if (!queue) {
    return { decision: 'allow', reason: 'machine policy admits quiet windows' }
  }
  if (queue.local_active_sessions === 0 && queue.heavy_held === 0) {
    return {
      decision: 'allow',
      reason: 'host has no competing local sessions; admitting quiet window immediately',
      max_lease_ms: DEFAULT_QUIET_MAX_LEASE_MS,
    }
  }
  const pending = Math.max(1, queue.pending)
  const runs = queue.recent_runs ?? []
  const lastEnded = queue.last_ended_ms ?? runs.at(-1)?.ended_ms
  if (lastEnded !== undefined && nowMs >= lastEnded) {
    // count consecutive runs in the active burst while gaps stay within QUIET_BATCH_GAP_MS
    let batchRuns = 0
    let batchStarted = lastEnded
    let prevStart: number | undefined
    for (let i = runs.length - 1; i >= 0; i--) {
      const run = runs[i]!
      if (prevStart !== undefined && prevStart - run.ended_ms > QUIET_BATCH_GAP_MS) break
      batchRuns += 1
      batchStarted = run.started_ms
      prevStart = run.started_ms
    }
    const maxBatchRuns = pending >= 4 ? 3 : 2
    const maxBatchMs = pending >= 4 ? 600_000 : 420_000
    const sinceLast = nowMs - lastEnded
    if (
      batchRuns > 0
      && sinceLast <= QUIET_BATCH_GAP_MS
      && batchRuns < maxBatchRuns
      && nowMs - batchStarted < maxBatchMs
    ) {
      return {
        decision: 'allow',
        reason: `continuing quiet batch (${batchRuns + 1}/${maxBatchRuns}; ${pending} queued)`,
        max_lease_ms: DEFAULT_QUIET_MAX_LEASE_MS,
      }
    }
    const cooldownMs = quietBatchCooldownMs(pending)
    if (sinceLast < cooldownMs) {
      const remS = Math.max(1, Math.ceil((cooldownMs - sinceLast) / 1000))
      return {
        decision: 'wait',
        reason: `throttled between quiet batches (${remS}s left; ${pending} queued, ${Math.round(cooldownMs / 1000)}s cadence)`,
      }
    }
  }
  const rawDebounceMs = quietDebounceMs(pending)
  const debounceMs = queue.admission_timeout_ms !== undefined
    ? Math.min(rawDebounceMs, Math.max(0, queue.admission_timeout_ms - QUIET_DEBOUNCE_HEADROOM_MS))
    : rawDebounceMs
  if (debounceMs > 0 && queue.oldest_pending_ms !== undefined && nowMs >= queue.oldest_pending_ms) {
    const waited = nowMs - queue.oldest_pending_ms
    if (waited < debounceMs) {
      const remS = Math.max(1, Math.ceil((debounceMs - waited) / 1000))
      return {
        decision: 'wait',
        reason: `debouncing quiet window to batch requests (${remS}s left; ${pending} queued)`,
      }
    }
  }
  return {
    decision: 'allow',
    reason: `admitting dynamic quiet window (${pending} queued)`,
    max_lease_ms: DEFAULT_QUIET_MAX_LEASE_MS,
  }
}

export function diskWaitLimit(cores: number): number {
  return Math.max(3, Math.floor(cores / 8))
}

export function diskWaitReason(cores: number, stalled = 0): string | undefined {
  if (stalled > diskWaitLimit(cores)) return `${stalled} processes are stalled in disk wait`
}

// a heavy window that names no cores reserves half the machine, at most 16
export function heavyCores(cores: number): number {
  return Math.min(16, Math.max(1, Math.floor(cores / 2)))
}

export function decideWindow(state: WindowState, request: WindowRequest) {
  const machines: Record<string, Record<string, unknown>> = {}
  for (const machine of state.machines) {
    const reason = diskWaitReason(machine.load.cores, machine.load.io_stalled_processes)
    const entry: Record<string, unknown> = {
      decision: reason ? 'wait' : 'allow',
      reason: reason ?? 'Disk wait is within heavy-work limits',
      heavy_idle_percent: 0,
      ...(machine.load.cores ? { heavy_cores: heavyCores(machine.load.cores) } : {}),
    }
    if (request.include_quiet) {
      entry.quiet = decideQuietSchedule(state.observed_at_ms, machine.load.quiet_queue)
    }
    if (request.include_governor_recovery) {
      entry.governor_recovery_idle_percent = RECOVERY_IDLE_PERCENT
    }
    if (request.include_session_limit) {
      entry.max_sessions = null
    }
    if (request.include_window_limits) {
      entry.maximum_io_stalled_processes = diskWaitLimit(machine.load.cores)
    }
    machines[machine.machine_id] = entry
  }
  return { machines }
}

export function decideWindowBackground(
  state: WindowActivity,
  request: { operation: 'quiet_defer' | 'maintenance' },
) {
  const maintenance = request.operation === 'maintenance'
  const activePendingQuiet = !!state.pending?.some(
    (entry) => entry?.kind === 'quiet' && !entry.quiet_deferred && !entry.unavailable,
  )
  const samplingQuiet = (!state.grants.some((entry) => entry?.kind === 'heavy') && activePendingQuiet)
    || !!state.pending?.some((entry) => entry?.kind === 'quiet' && entry.noise_wait)
  const quiet = state.grants.some((entry) => entry?.kind === 'quiet')
    || (maintenance ? activePendingQuiet : samplingQuiet)
  const pressure = maintenance && state.disk_pressure === true
  if (quiet && !pressure) {
    return { decision: 'wait', reason: 'quiet window active' }
  }
  return {
    decision: 'allow',
    reason: pressure ? 'disk pressure needs maintenance' : 'quiet window is clear',
    pressure,
    deadline_seconds: pressure ? 120 : 30,
    launcher: pressure ? ['nice', '-n', '19'] : ['taskpolicy', '-b'],
  }
}

export default defineRule<'window'>((ctx, request) =>
  request.operation === 'window'
    ? decideWindow(ctx.state as WindowState, request as WindowRequest)
    : decideWindowBackground(ctx.state as WindowActivity, request as { operation: 'quiet_defer' | 'maintenance' }),
)
