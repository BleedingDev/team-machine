import { type Href, One, router, routerStore } from 'one'
import { useSyncExternalStore } from 'react'
import { markChatTap } from '~/features/tm/perfProbe'
import { uiState } from '../../uiState'
import { dismissExpandedPipCards } from '../pipDismiss'
import { openPhoneChatRead, releasePhoneChatRead } from '../mobileChatOpenIntent'
import {
  getMobileOverviewSelectedSessionId,
  setMobileOverviewSelectedSessionId,
  useMobileOverviewSelectedSessionId,
} from '../overviewSelection'

// opening a chat from the shell. a phone and the Duo's cover display push the
// chat (app/session/[id]) inside the current tab's stack. a regular-width
// window, the Duo unfolded, shows the chat beside the list in the chats tab's
// split view, so opening one selects it there; `history` holds the chats
// opened before it for the toolbar's last-chat back.

// a reload reopens the last phone chat when the router has no saved route.
export const openChat = uiState('openChat', '', (stored): stored is string => typeof stored === 'string')

let wide = false
let coverDisplay = false
let history: readonly string[] = []
const listeners = new Set<() => void>()

export function showShellChats() {
  return router.navigate('/')
}

function setHistory(next: readonly string[]) {
  history = next
  listeners.forEach((listener) => listener())
}

// the shell reports whether its split view shows the chat beside the list.
export function setFocusedShellWide(next: boolean) {
  wide = next
}

// on the iPhone Duo's folded cover display, chats push inside the chats tab's
// stack so the side-rail tabs and native back button stay visible.
export function setFocusedShellCoverDisplay(next: boolean) {
  coverDisplay = next
}

export function isFocusedShellWide() {
  return wide
}

// the overview reports its list open over the chat (an upright regular-width
// window's overlay), so the shell hides its tab bar from over the list.
let listOverChat = false
const listOverChatListeners = new Set<() => void>()

export function isFocusedChatVisible(sessionId: string) {
  const pathname = routerStore.routeInfo?.pathname
  if (wide && pathname === '/') {
    return !listOverChat && getMobileOverviewSelectedSessionId() === sessionId
  }
  return /^\/(?:session|duo-chat)\/[^/]+$/.test(pathname ?? '') && openChat.get() === sessionId
}

export function setListOverChat(next: boolean) {
  if (listOverChat === next) return
  listOverChat = next
  listOverChatListeners.forEach((listener) => listener())
}

export function useListOverChat() {
  return useSyncExternalStore(
    (listener) => {
      listOverChatListeners.add(listener)
      return () => {
        listOverChatListeners.delete(listener)
      }
    },
    () => listOverChat,
  )
}

// a page pushed over a tab hides the shell's skin bar, which returns as the
// page starts closing back to the tab, as the native bar does.
let barReturning = false
const barReturningListeners = new Set<() => void>()

function setBarReturning(next: boolean) {
  if (barReturning === next) return
  barReturning = next
  barReturningListeners.forEach((listener) => listener())
}

export function settleShellBarReturn() {
  setBarReturning(false)
}

export function shellBarReturnListeners({ navigation, route }: {
  navigation: { getState(): { routes: readonly { key: string; name: string }[] } }
  route: { key: string }
}) {
  return {
    // a page covered by a push also reports closing; only a page still on top
    // of its tab is being popped.
    transitionStart(event: { data: { closing: boolean } }) {
      const { routes } = navigation.getState()
      if (event.data.closing && routes.at(-1)?.key === route.key && routes.at(-2)?.name === '(tabs)')
        setBarReturning(true)
    },
    gestureCancel: settleShellBarReturn,
  }
}

export function useShellBarReturning() {
  return useSyncExternalStore(
    (listener) => {
      barReturningListeners.add(listener)
      return () => {
        barReturningListeners.delete(listener)
      }
    },
    () => barReturning,
  )
}

// a chat picked from the list starts a fresh history.
export function selectFocusedChat(sessionId: string) {
  if (!wide) return openFocusedChat(sessionId)
  markChatTap(sessionId)
  setHistory([])
  setMobileOverviewSelectedSessionId(sessionId)
}

// a chat opened from a chat (a parent, a restart), another tab, a notification
// or a dock entry extends the history.
export async function openFocusedChat(sessionId: string) {
  dismissExpandedPipCards()
  markChatTap(sessionId)
  if (wide) {
    if (routerStore.routeInfo?.pathname !== '/') void showShellChats()
    const current = getMobileOverviewSelectedSessionId()
    if (sessionId === current) return
    setHistory(current ? [...history, current] : [])
    setMobileOverviewSelectedSessionId(sessionId)
    return
  }
  // a notification for the chat already showing leaves it in place.
  if (isFocusedChatVisible(sessionId)) return
  const href = (coverDisplay
    ? `/duo-chat/${encodeURIComponent(sessionId)}`
    : `/session/${encodeURIComponent(sessionId)}`) as Href
  if (One.platform !== 'ios' || sessionId.startsWith('pending-session-')) {
    return router.push(href)
  }
  const read = openPhoneChatRead(sessionId)
  try {
    await router.push(href)
  } finally {
    if (routerStore.routeInfo?.params.id !== sessionId) releasePhoneChatRead(read)
  }
}

// back to the previous chat that is still open; a chat closed since drops out
// of the way back.
export function backFocusedChat(isOpen: (sessionId: string) => boolean) {
  const rest = [...history]
  let previous = rest.pop()
  while (previous && !isOpen(previous)) previous = rest.pop()
  setHistory(previous ? rest : [])
  if (previous) setMobileOverviewSelectedSessionId(previous)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useFocusedChat() {
  return {
    sessionId: useMobileOverviewSelectedSessionId(),
    history: useSyncExternalStore(subscribe, () => history),
  }
}
