import { useSyncExternalStore } from 'react'
import { One } from 'one'
import { dismissKeyboard } from '../keyboardControl'

// the open Duo shows the feed as a row of cards over the tab in front instead of a
// tab of its own. `hosted` is whether the window has that place for it.
export type FeedPanelState = { hosted: boolean; open: boolean }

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

export function openFeedPanel() {
  dismissKeyboard()
  write({ hosted: state.hosted, open: true })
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
