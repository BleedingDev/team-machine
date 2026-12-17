import { useEffect } from 'react'
import { uiState } from '~/interface/tm/uiState'
import type { ProviderSetupRow } from '~/features/tm/fleetPolicy'

export type OnboardingStepId = 'agents' | 'folder' | 'phone' | 'start'
export type ProviderSetupState = 'ready' | 'signIn' | 'install' | 'unavailable'

export const ONBOARDING_STEPS: readonly OnboardingStepId[] = ['agents', 'folder', 'phone', 'start']
export const HOME_FOLDER = '~'

const isBoolean = (stored: unknown): stored is boolean => typeof stored === 'boolean'
const completed = uiState<boolean>('onboardingCompleted', false, isBoolean)
// the flow stays up once it starts, though its own sign-in terminals add chats
const started = uiState<boolean>('onboardingStarted', false, isBoolean)
const useCompleted = completed.use
const useStarted = started.use

export const completeOnboarding = () => {
  started.set(false)
  completed.set(true)
}
export const reopenOnboarding = () => {
  completed.set(false)
  started.set(true)
}

// a machine with no chats and no workspaces has never been used from any app,
// so every surface connected to it starts on the flow until the device finishes it.
// counts only mean something once the first sync has delivered them.
export function useOnboarding(machine: { live: boolean; loaded: boolean; sessions: number; workspaces: number }) {
  const isStarted = useStarted()
  const isCompleted = useCompleted()
  const fresh = !isCompleted && machine.live && machine.loaded && machine.sessions === 0 && machine.workspaces === 0
  useEffect(() => {
    if (fresh) started.set(true)
  }, [fresh])
  return isStarted || fresh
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
