import { readFeedStorage, writeFeedStorage } from './feedStorage'
import { flushOnExit } from '~/interface/tm/persistLifecycle'
import { startTransition, useMemo, useSyncExternalStore } from 'react'

// device-local timestamps let a re-shared item become new again.
const KEY = 'team-machine.feedCleared'
const MAX_CLEARED = 2000
const WRITE_DEBOUNCE_MS = 250

let snapshot: Readonly<Record<string, number>> = {}
const listeners = new Set<() => void>()
let pendingWriteTimer: ReturnType<typeof setTimeout> | undefined

function flushWrite() {
  if (pendingWriteTimer === undefined) return
  clearTimeout(pendingWriteTimer)
  pendingWriteTimer = undefined
  return writeFeedStorage(KEY, JSON.stringify(snapshot)).catch(() => {})
}

flushOnExit(flushWrite)

function publish(next: Record<string, number>, write: boolean) {
  snapshot = next
  startTransition(() => {
    for (const listener of listeners) listener()
  })
  if (write) {
    clearTimeout(pendingWriteTimer)
    pendingWriteTimer = setTimeout(flushWrite, WRITE_DEBOUNCE_MS)
  }
}

readFeedStorage(KEY)
  .then((stored) => {
    if (!stored) return
    const next = { ...snapshot }
    for (const [key, ts] of Object.entries(JSON.parse(stored))) {
      if (typeof ts === 'number' && !(key in next)) next[key] = ts
    }
    publish(next, false)
  })
  .catch(() => {})

export function setFeedCleared(keys: string | readonly string[], at = Date.now()) {
  const next = { ...snapshot }
  for (const key of typeof keys === 'string' ? [keys] : keys) next[key] = at
  const ids = Object.keys(next)
  const excess = ids.length - MAX_CLEARED
  if (excess === 1) {
    const oldest = ids.reduce((a, b) => (next[a] <= next[b] ? a : b))
    delete next[oldest]
  } else if (excess > 1) {
    ids.sort((a, b) => next[a] - next[b])
    for (let i = 0; i < excess; i++) delete next[ids[i]]
  }
  publish(next, true)
}

export function unmarkFeedCleared(keys: string | readonly string[]) {
  let next: Record<string, number> | undefined
  for (const key of typeof keys === 'string' ? [keys] : keys) {
    if (!(key in snapshot)) continue
    next ??= { ...snapshot }
    delete next[key]
  }
  if (next) publish(next, true)
}

export function getFeedCleared(): Readonly<Record<string, number>> {
  return snapshot
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const unsubscribeNothing = () => () => {}

export function useFeedCleared(enabled = true): Readonly<Record<string, number>> {
  const [subscribeCleared, readCleared] = useMemo(() => {
    let cached = snapshot
    return [
      enabled ? subscribe : unsubscribeNothing,
      () => {
        if (enabled) cached = snapshot
        return cached
      },
    ] as const
  }, [enabled])
  return useSyncExternalStore(subscribeCleared, readCleared, readCleared)
}
