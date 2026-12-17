import { startTransition, useEffect, useLayoutEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react'
import { flushOnExit } from '~/interface/tm/persistLifecycle'
import type { TeamMachineViewModel } from '../tm/types'
import type { SessionRow } from '../tm/zeroSchema'
import { nowMs } from '../tm/now'
import { deepEqual } from '../tm/storeModel'
import { FIXTURE_ONLY } from '../tm/storeConfig'
import { pruneInactiveSessions } from '../tm/storeRuntime'
import {
  hydrateSessionCache,
  readSessionCache,
  writeSessionCache,
} from '../tm/sessionCache'
import {
  MAX_CACHED_SESSIONS,
  applySessionSnapshot,
  buildSessionSnapshot,
  snapshotWriteDelay,
} from '../tm/sessionCacheModel'

export function useSessionSnapshotCache({
  scope,
  selectedSessionId,
  modelStore,
  hasSessionRows,
  sessionByIdRef,
  setModel,
  throttleMs,
}: {
  scope?: string
  selectedSessionId?: string
  modelStore: {
    readonly current: TeamMachineViewModel
    subscribe: (listener: () => void) => () => void
  }
  hasSessionRows: boolean
  sessionByIdRef: RefObject<ReadonlyMap<string, SessionRow>>
  setModel: Dispatch<SetStateAction<TeamMachineViewModel>>
  throttleMs: number
}) {
  const visits = useRef<string[]>([])
  const seededRef = useRef(false)
  const lastSnapshotMsRef = useRef(0)
  const lastActivityRef = useRef<TeamMachineViewModel['activityBySession'] | null>(null)
  const lastMessagesRef = useRef<TeamMachineViewModel['messagesBySession'] | null>(null)
  const hasSessionRowsRef = useRef(hasSessionRows)
  useLayoutEffect(() => {
    hasSessionRowsRef.current = hasSessionRows
  }, [hasSessionRows])
  const scheduleWriteRef = useRef<() => void>(() => {})

  useEffect(() => {
    if (!scope) return
    let cancelled = false
    let writeTimer: ReturnType<typeof setTimeout> | undefined

    let writing: Promise<void> | undefined
    const flush = () => {
      if (writeTimer === undefined) return writing
      clearTimeout(writeTimer)
      writeTimer = undefined
      if (!hasSessionRowsRef.current) return writing
      const latest = modelStore.current
      lastSnapshotMsRef.current = nowMs()
      lastActivityRef.current = latest.activityBySession
      lastMessagesRef.current = latest.messagesBySession
      const previous = readSessionCache(scope)
      const snapshot = buildSessionSnapshot(latest, sessionByIdRef.current, lastSnapshotMsRef.current, visits.current)
      const { activityBySession, messagesBySession } = snapshot
      const unchanged = previous
        ? deepEqual(previous.recentSessionIds, snapshot.recentSessionIds) &&
          deepEqual(previous.activityBySession, activityBySession) &&
          deepEqual(previous.messagesBySession, messagesBySession)
        : !Object.keys(activityBySession).length && !Object.keys(messagesBySession).length
      if (!unchanged) writing = writeSessionCache(scope, snapshot)
      return writing
    }

    const checkAndSchedule = () => {
      const current = modelStore.current
      if (!hasSessionRowsRef.current || writeTimer !== undefined) return
      if (
        lastActivityRef.current === current.activityBySession &&
        lastMessagesRef.current === current.messagesBySession
      ) {
        return
      }
      const delay = Math.max(
        2_000,
        snapshotWriteDelay(lastSnapshotMsRef.current, nowMs(), throttleMs)
      )
      writeTimer = setTimeout(flush, delay)
    }

    let unsubscribe: (() => void) | undefined
    const unregister = flushOnExit(flush)
    void hydrateSessionCache(scope).then((snapshot) => {
      if (cancelled) return
      visits.current = [...new Set([...visits.current, ...(snapshot?.recentSessionIds ?? [])])].slice(0, MAX_CACHED_SESSIONS)
      if (snapshot && !seededRef.current) {
        seededRef.current = true
        lastSnapshotMsRef.current = nowMs()
        startTransition(() => {
          setModel((previous) => applySessionSnapshot(previous, snapshot))
        })
      }
      scheduleWriteRef.current = checkAndSchedule
      unsubscribe = modelStore.subscribe(checkAndSchedule)
      checkAndSchedule()
    })

    return () => {
      cancelled = true
      scheduleWriteRef.current = () => {}
      unregister()
      unsubscribe?.()
      if (writeTimer !== undefined) clearTimeout(writeTimer)
    }
  }, [scope, modelStore, sessionByIdRef, setModel, throttleMs])

  useEffect(() => {
    if (selectedSessionId && visits.current[0] !== selectedSessionId) {
      visits.current = [selectedSessionId, ...visits.current.filter((id) => id !== selectedSessionId)].slice(0, MAX_CACHED_SESSIONS)
      lastActivityRef.current = null
      const keep = new Set(visits.current)
      // a fixture seed has nothing to reload an evicted chat from
      if (!FIXTURE_ONLY) startTransition(() => {
        setModel((previous) => pruneInactiveSessions(previous, keep))
      })
    }
    if (scope && hasSessionRows) scheduleWriteRef.current()
  }, [scope, hasSessionRows, selectedSessionId, setModel])
}
