import { useSyncExternalStore } from 'react'
import { One } from 'one'
import { dismissKeyboard } from '../keyboardControl'
import type { FeedEntry } from '~/features/tm/feed/model'

// the open Duo shows the feed as a row of cards over the whole app instead of a tab
// or a floating card. `hosted` is whether the window has that place for it, and
// `entry` the card it opens on.
export type FeedPanelState = { hosted: boolean; open: boolean; entry?: FeedEntry }

let state: FeedPanelState = { hosted: false, open: false }
const listeners = new Set<() => void>()

function write(next: FeedPanelState) {
  state = next
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function setFeedPanelHosted(hosted: boolean) {
  if (state.hosted !== hosted) write({ hosted, open: false })
}

export function feedPanelHosted() {
  return state.hosted
}

export function openFeedPanel(entry?: FeedEntry) {
  dismissKeyboard()
  write({ hosted: state.hosted, open: true, entry })
}

export function showFeedPanel() {
  void One.Haptics.selection()
  openFeedPanel()
}

export function closeFeedPanel() {
  if (state.open) write({ hosted: state.hosted, open: false })
}

export function useFeedPanel() {
  return useSyncExternalStore(subscribe, () => state)
}
