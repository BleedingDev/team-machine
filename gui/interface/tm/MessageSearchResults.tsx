import { useEffect, useState } from 'react'
import { style } from 'one'
import { TeamMachineClient, type ApiSearchHit } from '~/features/tm/api'
import { useTeamMachineConnectionValue } from '~/features/tm/store'
import { column, scrollY } from '~/interface/layout'
import { requestChatAnchor } from './chatAnchor'
import { SidebarEmpty, SidebarRow, SidebarSectionLabel } from './sidebarParts'
import { relativeTime } from './textUtils'

const MIN_QUERY = 3
const DEBOUNCE_MS = 250
const RESULT_LIMIT = 20

const results = style(column, scrollY, { maxHeight: '45%', flexGrow: 0, flexShrink: 0, paddingBottom: 6 })
const retry = style({ cursor: 'pointer', color: 'var(--color12)', fontWeight: '600', fontSize: 12 })

type Search = { query: string; hits: readonly ApiSearchHit[]; state: 'loading' | 'done' | 'error' }

// message text is never in Zero: the daemon's fleet search answers on demand, and
// undefined means the query is too short or the daemon is unreachable
export function useMessageSearch(query: string, limit = RESULT_LIMIT) {
  const connection = useTeamMachineConnectionValue()
  const [search, setSearch] = useState<Search>()
  const [attempt, setAttempt] = useState(0)
  const trimmed = query.trim()
  const enabled = trimmed.length >= MIN_QUERY && connection.status === 'live' && !!connection.url
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setSearch((current) => ({ query: trimmed, hits: current?.query === trimmed ? current.hits : [], state: 'loading' }))
      new TeamMachineClient({ baseUrl: connection.url, token: connection.token, pin: connection.pin })
        .search(trimmed, limit, { signal: controller.signal })
        .then(
          (response) => setSearch({ query: trimmed, hits: response.hits, state: 'done' }),
          () => {
            if (!controller.signal.aborted) setSearch({ query: trimmed, hits: [], state: 'error' })
          },
        )
    }, DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [attempt, connection.pin, connection.token, connection.url, enabled, limit, trimmed])
  if (!enabled) return undefined
  // a new query reads as loading until its debounce fires
  const current = search?.query === trimmed ? search : { query: trimmed, hits: [], state: 'loading' as const }
  return { ...current, retry: () => setAttempt((value) => value + 1) }
}

// a hit opens its chat at the message
export function openMessageHit(hit: ApiSearchHit, open: (sessionId: string) => void) {
  requestChatAnchor({ sessionId: hit.session_id, seq: hit.seq ?? undefined, tsMs: hit.ts_ms })
  open(hit.session_id)
}

// the narrow sidebar's message results under its own search field
export function MessageSearchResults({ query, onOpenSession }: { query: string; onOpenSession: (id: string) => void }) {
  const search = useMessageSearch(query)
  if (!search) return null
  const trimmed = search.query
  return (
    <div {...results}>
      <SidebarSectionLabel
        title="Messages"
        trailing={search.state === 'error'
          ? <span {...retry} role="button" onClick={search.retry}>Retry</span>
          : undefined}
      />
      {search.state === 'loading' && search.hits.length === 0 ? <SidebarEmpty text="Searching…" /> : null}
      {search.state === 'error' ? <SidebarEmpty text="Message search failed" /> : null}
      {search.state === 'done' && search.hits.length === 0 ? <SidebarEmpty text="No messages match" /> : null}
      {search.hits.map((hit) => (
        <SidebarRow
          key={`${hit.session_id}:${hit.seq ?? hit.ts_ms}`}
          label={hit.title || hit.session_id}
          subtitle={snippet(hit.text, trimmed)}
          trailing={<SidebarEmpty text={relativeTime(hit.ts_ms)} />}
          onPress={() => openMessageHit(hit, onOpenSession)}
        />
      ))}
    </div>
  )
}

// the line around the first matched term, so the reason a row matched shows
export function snippet(text: string, query: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  const lower = flat.toLowerCase()
  const at = query.toLowerCase().split(/\s+/).map((term) => lower.indexOf(term)).filter((index) => index >= 0).sort((a, b) => a - b)[0] ?? 0
  const start = Math.max(0, at - 24)
  return (start > 0 ? '…' : '') + flat.slice(start, start + 140)
}
