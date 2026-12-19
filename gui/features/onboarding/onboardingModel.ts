import { useEffect, useSyncExternalStore } from 'react'
import { uiState } from '~/interface/tm/uiState'
import type { ProviderSetupRow } from '~/features/tm/fleetPolicy'

export type OnboardingStepId = 'agents' | 'folder' | 'phone' | 'start'
export type ProviderSetupState = 'ready' | 'signIn' | 'install' | 'unavailable'
export type OnboardingStart = false | 'auto' | 'manual'

export const ONBOARDING_STEPS: readonly OnboardingStepId[] = ['agents', 'folder', 'phone', 'start']
export const HOME_FOLDER = '~'
// wait briefly before persisting an auto-latch so a transient empty frame never sticks
export const ONBOARDING_LATCH_SETTLE_MS = 1_500

const isBoolean = (stored: unknown): stored is boolean => typeof stored === 'boolean'
// legacy `true` from earlier builds normalizes to `'auto'` so populated machines self-heal
const isOnboardingStart = (stored: unknown): stored is boolean | OnboardingStart =>
  typeof stored === 'boolean' || stored === 'auto' || stored === 'manual'
const isStringArray = (stored: unknown): stored is string[] =>
  Array.isArray(stored) && stored.every((entry) => typeof entry === 'string')

const completed = uiState<boolean>('onboardingCompleted', false, isBoolean)
// the flow stays up once it starts, though its own sign-in terminals add chats
const started = uiState<boolean | OnboardingStart>('onboardingStarted', false, isOnboardingStart)
const ownSessionIdsState = uiState<string[]>('onboardingSessionIds', [], isStringArray)
const useCompleted = completed.use
const useStarted = started.use
const useOwnSessionIds = ownSessionIdsState.use

const normalizeStart = (value: boolean | OnboardingStart): OnboardingStart =>
  value === true ? 'auto' : value

let inFlightSignInSpawns = 0
const signInSpawnListeners = new Set<() => void>()
const subscribeSignInSpawns = (listener: () => void) => {
  signInSpawnListeners.add(listener)
  return () => { signInSpawnListeners.delete(listener) }
}
const getSpawningSignIn = () => inFlightSignInSpawns > 0
const notifySignInSpawns = () => {
  for (const listener of [...signInSpawnListeners]) listener()
}

export const beginOnboardingSession = () => {
  inFlightSignInSpawns += 1
  if (!completed.get() && normalizeStart(started.get()) === false) {
    started.set('auto')
  }
  notifySignInSpawns()
}

export const endOnboardingSession = (sessionId?: string) => {
  if (sessionId) {
    const current = ownSessionIdsState.get()
    if (!current.includes(sessionId)) ownSessionIdsState.set([...current, sessionId])
  }
  inFlightSignInSpawns = Math.max(0, inFlightSignInSpawns - 1)
  notifySignInSpawns()
}

export const completeOnboarding = () => {
  started.set(false)
  ownSessionIdsState.set([])
  completed.set(true)
}

export const reopenOnboarding = () => {
  completed.set(false)
  ownSessionIdsState.set([])
  started.set('manual')
}

export function isOnboardingReady(input: {
  connectionStatus: string
  syncConnected: boolean
  scopeWarning?: string
  loaded: boolean
  hasParticipantScope?: () => boolean
  isEmpty: boolean
}): { live: boolean; loaded: boolean } {
  // degraded participant routes ("Connected to X only, not the fleet") never prove a machine is fresh
  const scopeRestricted = Boolean(input.scopeWarning) || (
    input.isEmpty &&
    input.connectionStatus === 'live' &&
    Boolean(input.hasParticipantScope?.())
  )
  return {
    live: input.connectionStatus === 'live' && input.syncConnected && !scopeRestricted,
    loaded: input.loaded,
  }
}

export function resolveOnboardingAction(input: {
  started: boolean | OnboardingStart
  completed: boolean
  live: boolean
  loaded: boolean
  sessionIds: readonly string[]
  workspaces: number
  ownSessionIds: readonly string[]
  spawningSignIn: boolean
}): { show: boolean; shouldLatch: boolean; shouldClear: boolean } {
  const mode = normalizeStart(input.started)
  if (mode === 'manual') return { show: true, shouldLatch: false, shouldClear: false }
  if (input.completed) return { show: false, shouldLatch: false, shouldClear: mode !== false }
  if (!input.live || !input.loaded) {
    return { show: mode === 'auto', shouldLatch: false, shouldClear: false }
  }
  const ownSet = input.ownSessionIds.length ? new Set(input.ownSessionIds) : undefined
  const hasHistory =
    input.workspaces > 0 ||
    input.sessionIds.some((id) => !ownSet?.has(id))
  if (hasHistory) {
    if (input.spawningSignIn) {
      return { show: mode === 'auto', shouldLatch: false, shouldClear: false }
    }
    return { show: false, shouldLatch: false, shouldClear: mode === 'auto' }
  }
  return { show: true, shouldLatch: mode === false, shouldClear: false }
}

// a machine with no chats and no workspaces has never been used from any app,
// so every surface connected to it starts on the flow until the device finishes it.
// counts only mean something once the full, un-degraded sync has delivered them.
export function useOnboarding(machine: {
  live: boolean
  loaded: boolean
  sessions: readonly { id: string }[]
  workspaces: number
}) {
  const isStarted = useStarted()
  const isCompleted = useCompleted()
  const ownSessionIds = useOwnSessionIds()
  const spawningSignIn = useSyncExternalStore(subscribeSignInSpawns, getSpawningSignIn, getSpawningSignIn)
  const action = resolveOnboardingAction({
    started: isStarted,
    completed: isCompleted,
    live: machine.live,
    loaded: machine.loaded,
    sessionIds: machine.sessions.map((session) => session.id),
    workspaces: machine.workspaces,
    ownSessionIds,
    spawningSignIn,
  })
  useEffect(() => {
    if (action.shouldClear) {
      started.set(false)
      if (ownSessionIdsState.get().length) ownSessionIdsState.set([])
      return
    }
    if (!action.shouldLatch) return
    const timer = setTimeout(() => {
      if (!completed.get() && normalizeStart(started.get()) === false) {
        started.set('auto')
      }
    }, ONBOARDING_LATCH_SETTLE_MS)
    return () => clearTimeout(timer)
  }, [action.shouldClear, action.shouldLatch])
  return action.show
}

export const ONBOARDING_COPY = {
  agents: {
    title: 'Set up your agents',
    lead: (machine: string | undefined) => `Team Machine runs the coding agents on ${machine || 'this machine'}. Sign in to at least one.`,
  },
  folder: { title: 'Pick a folder for your first chat', lead: 'Every chat can start in its own folder.' },
  start: {
    title: 'What should we work on?',
    lead: (folder: string, provider: string | undefined) =>
      `Your first chat starts in ${folder}${provider ? ` with ${provider}` : ''}. Tell it what to do and send.`,
  },
} as const

export function folderLabel(path: string) {
  const trimmed = path.replace(/\/+$/, '')
  if (!trimmed || trimmed === HOME_FOLDER) return 'Home'
  return trimmed.slice(trimmed.lastIndexOf('/') + 1) || trimmed
}

// home first, then the machine's recent folders
export const folderOptions = (recentFolders: readonly string[]) =>
  [HOME_FOLDER, ...recentFolders.filter((path) => path !== HOME_FOLDER)]

export function providerSetupState(provider: ProviderSetupRow): ProviderSetupState {
  if (provider.installed && provider.signed_in === true) return 'ready'
  if (provider.installed) return 'signIn'
  return provider.install_command ? 'install' : 'unavailable'
}

// providers worth showing: installed ones and ones this machine can install
export function setupProviders(providers: readonly ProviderSetupRow[]) {
  return providers.filter((provider) => providerSetupState(provider) !== 'unavailable')
}

export const readyProviderIds = (providers: readonly ProviderSetupRow[]) =>
  providers.filter((provider) => providerSetupState(provider) === 'ready').map((provider) => provider.id)

export const anyProviderReady = (providers: readonly ProviderSetupRow[]) => readyProviderIds(providers).length > 0
