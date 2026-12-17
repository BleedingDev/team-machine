import { useCallback, useMemo } from 'react'
import { useZeroSessionSource, useZeroSessions } from './useSessionCollection'
export { useZeroSessions } from './useSessionCollection'

import { preload, useQuery, useSingularQueryWithEquality } from '../tm/zeroClient'
import { zeroClientAvailable } from '../tm/zeroClientGate'
import { feedHistoryConfig, feedHistoryLoad } from '~/interface/tm/mobile/feedHistoryPref'
import { useFixtureRows } from '../tm/conformanceScenarioContext'
import { sessionById } from '../tm/data/session/queries'
import { messagesBySession } from '../tm/data/message/queries'
import { messageWindowQueryLimit } from './selectedMessageWindowModel'
import { summaryChunksBySession } from '../tm/data/summaryChunk/queries'
import { usePendingSessionChanges, withPendingSessionChanges } from '../tm/pendingSessionChanges'
import { isLive } from '../tm/sessionView'
import type { MessageRow, SessionRow, SummaryChunkRow } from '../tm/zeroSchema'

const EMPTY_MESSAGE_ROWS: readonly MessageRow[] = Object.freeze([])
const EMPTY_SUMMARY_CHUNK_ROWS: readonly SummaryChunkRow[] = Object.freeze([])
const COMPLETE_RESULT = Object.freeze({ type: 'complete' as const })

// a fixture build serves its own session rows in place of Zero's, split the way
// the Zero collection is.
export function sessionsWithFixture(
  zeroRows: ReturnType<typeof useZeroSessions>,
  fixtureRows: ReturnType<typeof useFixtureRows>,
) {
  if (!fixtureRows) return zeroRows
  const liveRows: SessionRow[] = []
  const recentExitedRows: SessionRow[] = []
  for (const row of fixtureRows.sessions) {
    if (isLive(row)) liveRows.push(row)
    else recentExitedRows.push(row)
  }
  return {
    rows: fixtureRows.sessions,
    liveRows,
    recentExitedRows,
    result: COMPLETE_RESULT,
  }
}

export function useSessions() {
  const zeroRows = useZeroSessions()
  const fixtureRows = useFixtureRows()
  return useMemo(() => sessionsWithFixture(zeroRows, fixtureRows), [fixtureRows, zeroRows])
}

// the current rows on demand, for a press that needs them without re-rendering on every session change
export function useSessionsReader() {
  const roster = useZeroSessionSource()
  const fixtureRows = useFixtureRows()
  return useCallback(() => sessionsWithFixture(roster.read(), fixtureRows).rows, [fixtureRows, roster])
}

function useZeroSession(id: string | undefined) {
  const [row, result] = useQuery(
    sessionById,
    { id: id || '' },
    { enabled: !!id, ttl: '1m' }
  )
  const pending = usePendingSessionChanges()
  return useMemo(() => ({ session: row && withPendingSessionChanges([row], pending)[0], result }), [pending, row, result])
}

export function useSession(id: string | undefined) {
  const zeroSession = useZeroSession(id)
  const fixtureRows = useFixtureRows()
  return useMemo(
    () =>
      fixtureRows
        ? {
            session: id
              ? fixtureRows.sessions.find((session) => session.id === id)
              : undefined,
            result: COMPLETE_RESULT,
          }
        : zeroSession,
    [fixtureRows, id, zeroSession],
  )
}

function sameSessionLiveState(previous: SessionRow | undefined, next: SessionRow | undefined) {
  return Boolean(previous && isLive(previous)) === Boolean(next && isLive(next))
}

export function useSessionIsLive(id: string | undefined): boolean | undefined {
  const fixtureRows = useFixtureRows()
  const [row] = useSingularQueryWithEquality<SessionRow, { id: string }>(
    sessionById,
    { id: id || '' },
    { enabled: !!id && !fixtureRows, ttl: '1m' },
    sameSessionLiveState,
  )
  if (!id) return undefined
  if (fixtureRows) {
    const matched = fixtureRows.sessions.find((session) => session.id === id)
    return matched ? isLive(matched) : undefined
  }
  return row ? isLive(row) : undefined
}

const sameSessionMachine = (previous: SessionRow | undefined, next: SessionRow | undefined) =>
  previous?.machine_id === next?.machine_id

export function useSessionMachineId(id: string | undefined) {
  const fixtureRows = useFixtureRows()
  const [row] = useSingularQueryWithEquality<SessionRow, { id: string }>(
    sessionById,
    { id: id || '' },
    { enabled: !!id && !fixtureRows, ttl: '1m' },
    sameSessionMachine,
  )
  return fixtureRows ? fixtureRows.sessions.find((session) => session.id === id)?.machine_id : row?.machine_id
}

export function useSessionMessages(sessionId: string | undefined, limit?: number) {
  const [rows, result] = useQuery(
    messagesBySession,
    { session_id: sessionId || '', limit },
    // keep recently-viewed conversations warm briefly so re-entry is instant
    // without pinning dozens of native Zero watches in iOS memory.
    { enabled: !!sessionId, ttl: '1m' }
  )
  const stableRows = rows ?? EMPTY_MESSAGE_ROWS
  return useMemo(() => ({ rows: stableRows, result }), [stableRows, result])
}

// the window a newly opened chat asks for first (useSelectedMessageWindow: one feed
// history page and its headroom), so a released preload is the chat's own query
// and it picks the rows up without another fetch.
function openingMessages(sessionId: string) {
  const limit = messageWindowQueryLimit(feedHistoryConfig(feedHistoryLoad()).page)
  return preload(messagesBySession, { session_id: sessionId, limit }, { ttl: 45_000 })
}

// warms a row's chat from press-in, so its rows are local by the release.
// before the Zero client exists (a cold start, a reconnect, a fixture build)
// there is nothing to warm and limesync throws, which broke the row's press
// into a long press. the chat's own query loads once the client is up.
export function preloadSessionMessages(sessionId: string): (() => void) | undefined {
  if (!zeroClientAvailable()) return
  return openingMessages(sessionId).cleanup
}

// resolves once a chat's opening messages have their server result, at once when already synced
export async function sessionMessagesLoaded(sessionId: string) {
  if (!zeroClientAvailable()) return
  const { complete, cleanup } = openingMessages(sessionId)
  try {
    await complete
  } finally {
    cleanup()
  }
}

export function useSessionSummaryChunks(sessionId: string | undefined) {
  const [rows, result] = useQuery(
    summaryChunksBySession,
    { session_id: sessionId || '' },
    { enabled: !!sessionId, ttl: '1m' },
  )
  const stableRows = rows ?? EMPTY_SUMMARY_CHUNK_ROWS
  return useMemo(() => ({ rows: stableRows, result }), [stableRows, result])
}
