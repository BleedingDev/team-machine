import { useLayoutEffect, useSyncExternalStore, type RefObject } from 'react'
import { One, style, useSafeAreaInsets } from 'one'
import { IS_MACOS } from '~/features/tm/platform'
import { column } from '~/interface/layout'

// iPhone stacks toasts top center below the status bar, where a swipe
// dismisses them; pointer platforms stack under the header at the chat's right
// edge, clear of a split beside it, with a close button.
export const TOUCH_DISMISS = One.platform === 'ios'

type ToastPane = { node: HTMLElement; right: number; width: number }
let toastPane: ToastPane | undefined
const listeners = new Set<() => void>()
const readToastPane = () => toastPane

function setToastPane(next: ToastPane | undefined) {
  if (toastPane?.node === next?.node && toastPane?.right === next?.right && toastPane?.width === next?.width) return
  toastPane = next
  for (const listener of listeners) listener()
}

function subscribeToastPane(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

// the pane toasts stay inside while it is on screen
export function useToastPane(ref: RefObject<HTMLElement | null>, shown: boolean) {
  useLayoutEffect(() => {
    const node = ref.current
    if (!shown || !node) return
    const measure = () => {
      const { right, width } = node.getBoundingClientRect()
      if (width > 0) setToastPane({ node, right: window.innerWidth - right, width })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => {
      observer.disconnect()
      // a chat that replaced this one has already claimed the toasts
      if (toastPane?.node === node) setToastPane(undefined)
    }
  }, [ref, shown])
}

export function useToastViewportStyle() {
  const safeTop = useSafeAreaInsets().top
  const pane = useSyncExternalStore(subscribeToastPane, readToastPane, readToastPane)
  if (TOUCH_DISMISS) return style(iosToastViewport, { top: safeTop + 16 })
  return style(pointerToastViewport, {
    top: HEADER_HEIGHT + EDGE_GAP,
    right: (pane?.right ?? 0) + EDGE_GAP,
    width: Math.min(TOAST_WIDTH, (pane?.width ?? Infinity) - EDGE_GAP * 2),
  })
}

const HEADER_HEIGHT = IS_MACOS ? 41 : 52
const EDGE_GAP = 12
const TOAST_WIDTH = 360

const pointerToastViewport = style({
  position: 'fixed',
  left: 'auto',
  bottom: 'auto',
  margin: 0,
  zIndex: 100000,
})

const iosToastViewport = style(column, {
  position: 'absolute',
  left: 16,
  right: 16,
  alignItems: 'center',
})
