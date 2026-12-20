import { style, useSafeAreaInsets } from 'one'
import { iOS } from 'one/ios'
import { useCallback, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { column, fill } from '~/interface/layout'
import { Portal, PortalHost } from '~/interface/platform/overlayPortals'
import { usePipSheetAvoidance } from '~/interface/tm/FloatingPip'

// the phone's one bottom sheet. it is presented once above the root stack, so
// moving between Home's places and a chat never dismisses or re-presents it:
// the screen in front renders its dock into the sheet through DockSheetContent
// and both share one height.
const Swift = iOS
const HOST = 'team-machine-dock-sheet'
const BAR_TOP = 5
const BAR_HEIGHT = 44
const BAR_BOTTOM = 4
export const DOCK_SHEET_MIN_HEIGHT = BAR_TOP + BAR_HEIGHT + BAR_BOTTOM
export const DOCK_SHEET_MIN = { height: DOCK_SHEET_MIN_HEIGHT } as const
const DETENTS = [DOCK_SHEET_MIN, 'medium', 'large'] as const
export type DockSheetDetent = (typeof DETENTS)[number]
// the native sheet reports its height detent as a fresh object
const canonical = (detent: DockSheetDetent): DockSheetDetent =>
  typeof detent === 'object' && detent.height === DOCK_SHEET_MIN_HEIGHT ? DOCK_SHEET_MIN : detent

let detent: DockSheetDetent = DOCK_SHEET_MIN
let owners = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((listener) => listener())
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
const readDetent = () => detent
const readOwners = () => owners

export function setDockSheetDetent(next: DockSheetDetent | ((current: DockSheetDetent) => DockSheetDetent)) {
  const value = canonical(typeof next === 'function' ? next(detent) : next)
  if (value === detent) return
  detent = value
  emit()
}

export function useDockSheetDetent() {
  return useSyncExternalStore(subscribe, readDetent)
}

// the front screen's dock; with `initial` it takes the sheet at that height.
export function DockSheetContent({ name, initial, children }: { name: string; initial?: DockSheetDetent; children: ReactNode }) {
  const [start] = useState(initial)
  useLayoutEffect(() => {
    owners += 1
    if (start) setDockSheetDetent(start)
    emit()
    return () => {
      owners -= 1
      emit()
    }
  }, [start])
  return (
    <Portal hostName={HOST} name={`dock-sheet:${name}`} style={content}>
      {children}
    </Portal>
  )
}

const keepPresented = () => {}

export function DockSheet() {
  const height = useDockSheetDetent()
  const owned = useSyncExternalStore(subscribe, readOwners) > 0
  // a screen hands the sheet to the next across a commit or two; stay presented
  // through the handover so the sheet itself never moves.
  const [presented, setPresented] = useState(owned)
  if (owned && !presented) setPresented(true)
  useLayoutEffect(() => {
    if (owned || !presented) return
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setPresented(readOwners() > 0))
    })
    return () => cancelAnimationFrame(frame)
  }, [owned, presented])
  const onDetent = useCallback((next: unknown) => setDockSheetDetent(next as DockSheetDetent), [])
  // the sheet draws above the pip layer, so the pip stops at its resting top
  usePipSheetAvoidance(DOCK_SHEET_MIN_HEIGHT + useSafeAreaInsets().bottom, presented)
  if (!presented) return null
  return (
    <Swift.Sheet
      isPresented
      onIsPresentedChange={keepPresented}
      presentationDetents={DETENTS}
      selectedDetent={height}
      onSelectedDetentChange={onDetent}
      interactiveDismissDisabled
      presentationBackgroundInteraction={{ enabledUpThrough: DOCK_SHEET_MIN }}
      presentationDragIndicator="hidden"
      presentationContentInteraction="scrolls"
    >
      <div {...page} data-testid="dock-sheet">
        <PortalHost name={HOST} style={content} />
      </div>
    </Swift.Sheet>
  )
}

const page = style(column, fill)
const content = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } as const
