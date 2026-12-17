import { type Href, router } from 'one'

// a shell job opens as its own terminal screen; the chat's back returns to the chat.
// a title names a shell the daemon only knows by its id
export function openSessionTerminal(sessionId: string, title?: string) {
  const query = title ? `?${new URLSearchParams({ title })}` : ''
  router.push(`/session/${encodeURIComponent(sessionId)}/terminal${query}` as Href)
}
