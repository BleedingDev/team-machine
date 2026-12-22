import { createContext, startTransition, useContext, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { nowMs } from '~/features/tm/now'
import { cancelScrollUpdate, deferWhileScrolling } from '~/features/tm/zero/scrollUpdates'

type Listener = (now: number) => void
type Scope = RefObject<Set<Listener> | null>
export const ClockScope = createContext<Scope | null>(null)

// keep the scope stable so covering a list doesn't re-render each clock reader.
export function useClockScope(active: boolean) {
  const scope = useRef<Set<Listener> | null>(null)
  useLayoutEffect(() => {
    const pending = scope.current
    scope.current = active ? null : new Set()
    if (active && pending?.size) publish(pending)
  }, [active])
  return scope
}

function publish(listeners: Set<Listener>) {
  const now = nowMs()
  startTransition(() => {
    for (const notify of listeners) notify(now)
  })
}

const clocks = new Map<number, ReturnType<typeof createClock>>()

function createClock(intervalMs: number) {
  let timer: ReturnType<typeof setInterval>
  const listeners = new Set<Listener>()
  const flush = () => publish(listeners)
  return {
    subscribe(listener: Listener, scope: Scope | null) {
      const notify = (now: number) => {
        if (scope?.current) scope.current.add(listener)
        else listener(now)
      }
      if (!listeners.size) {
        timer = setInterval(() => {
          if (!deferWhileScrolling(flush)) flush()
        }, intervalMs)
      }
      listeners.add(notify)
      return () => {
        listeners.delete(notify)
        scope?.current?.delete(listener)
        if (!listeners.size) {
          clearInterval(timer)
          cancelScrollUpdate(flush)
        }
      }
    },
  }
}

export function useClockTick(notify: Listener, intervalMs = 30_000, enabled = true) {
  const scope = useContext(ClockScope)
  const lastTick = useRef(0)
  useEffect(() => {
    // the reader took the time when it mounted
    lastTick.current ||= nowMs()
    if (!enabled) return
    const tick = (now: number) => {
      lastTick.current = now
      notify(now)
    }
    // back from a short pause the time is no older than between two ticks
    if (nowMs() - lastTick.current >= intervalMs) startTransition(() => tick(nowMs()))
    let clock = clocks.get(intervalMs)
    if (!clock) clocks.set(intervalMs, (clock = createClock(intervalMs)))
    return clock.subscribe(tick, scope)
  }, [enabled, intervalMs, notify, scope])
}

export function useNowTick(intervalMs = 30_000, enabled = true) {
  const [now, setNow] = useState(nowMs)
  useClockTick(setNow, intervalMs, enabled)
  return now
}
