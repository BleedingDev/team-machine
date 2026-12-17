import { useSyncExternalStore } from 'react'
import { isLoopbackDaemonUrl } from './localDaemonToken'

export type LocalDaemonStartup =
  | { status: 'installing' }
  | { status: 'running' }
  | { status: 'move'; move: () => Promise<void> }
  | { status: 'failed'; reason: string; retry: () => void }

let startup: LocalDaemonStartup | null = null
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function setLocalDaemonStartup(next: LocalDaemonStartup) {
  startup = next
  for (const listener of listeners) listener()
}

export function useLocalDaemonStartup() {
  return useSyncExternalStore(subscribe, () => startup, () => null)
}

export function usePendingLocalDaemonStartup(url: string | null | undefined) {
  const state = useLocalDaemonStartup()
  return state && state.status !== 'running' && (!url || isLoopbackDaemonUrl(url)) ? state : null
}
