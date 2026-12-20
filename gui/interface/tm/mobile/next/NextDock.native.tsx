import { One, style, systemColor, useRouter, type Href, type SFSymbolName } from 'one'
import { iOS } from 'one/ios'
import { Activity, useCallback, useState } from 'react'
import { column, fill, row } from '~/interface/layout'
import { BoardTasks } from './BoardTasks.native'
import { CodeView } from './CodeView.native'
import { Fleet, useFleetMachines } from './Fleet.native'
import { FeedList } from './FeedList.native'
import { WidgetDashboard } from './widgets/WidgetDashboard.native'
import { reselectTab } from '../tabReselect'

// the phone's dock: its five places. a chat's dock (FocusedChat) adds that
// chat's own views as a last page.
export type DockId = 'home' | 'dashboard' | 'tasks' | 'code' | 'fleet'
type DockItem = { id: DockId; label: string; symbol: string; selectedSymbol?: string; href: Href }

const DOCK_ITEMS: readonly DockItem[] = [
  { id: 'home', label: 'Home', symbol: 'bubble.left.and.bubble.right', selectedSymbol: 'bubble.left.and.bubble.right.fill', href: '/' },
  { id: 'dashboard', label: 'Dashboard', symbol: 'gauge.with.dots.needle.67percent', href: '/dashboard' },
  { id: 'tasks', label: 'Tasks', symbol: 'checklist', href: '/tasks' },
  { id: 'code', label: 'Code', symbol: 'chevron.left.forwardslash.chevron.right', href: '/code' },
  { id: 'fleet', label: 'Fleet', symbol: 'server.rack', href: '/fleet' },
]
const RESELECT_TAB = { home: 'chats', dashboard: 'dashboard', tasks: 'tasks', code: 'code', fleet: 'fleet' } as const

const Swift = iOS
const keepPresented = () => {}
const VIEW_BAR_HEIGHT = 44
const BAR_TOP = 5
const BAR_BOTTOM = 4
export const DOCK_MIN_HEIGHT = BAR_TOP + VIEW_BAR_HEIGHT + BAR_BOTTOM
// the floating sheet's side inset at its resting height
export const DOCK_SIDE_INSET = 28
// how far the resting sheet's top sits below the safe area plus its detent
export const DOCK_SAFE_AREA_OVERLAP = 14
const DOCK_MIN = { height: DOCK_MIN_HEIGHT } as const
const DETENTS = [DOCK_MIN, 'medium', 'large'] as const
type Detent = (typeof DETENTS)[number]
const canonical = (detent: Detent): Detent =>
  typeof detent === 'object' && detent.height === DOCK_MIN_HEIGHT ? DOCK_MIN : detent

// a touch-down names the icon the finger started on, so a drag that raises
// the sheet opens on it.
function DockRow({ selected, onPressStart, onPress }: {
  selected: DockId
  onPressStart: (item: DockItem) => void
  onPress: (item: DockItem) => void
}) {
  return (
    <div {...viewBar} role="tablist">
      {DOCK_ITEMS.map((item) => (
        <DockButton key={item.id} item={item} selected={item.id === selected} onPressStart={onPressStart} onPress={onPress} />
      ))}
    </div>
  )
}

function DockButton({ item, selected, onPressStart, onPress }: {
  item: DockItem
  selected: boolean
  onPressStart: (item: DockItem) => void
  onPress: (item: DockItem) => void
}) {
  return (
    <div
      {...(selected ? viewButtonSelected : viewButton)}
      data-testid={`next-dock-${item.id}`}
      role="tab"
      aria-label={item.label}
      aria-selected={selected}
      onPointerDown={() => onPressStart(item)}
      onClick={() => onPress(item)}
    >
      <Swift.Image
        systemName={(selected && item.selectedSymbol ? item.selectedSymbol : item.symbol) as SFSymbolName}
        style={VIEW_SYMBOL}
        swiftStyle={{
          imageScale: 'medium',
          fontSize: 19,
          foregroundStyle: selected ? systemColor.label : systemColor.secondaryLabel,
          frameWithWidthAndHeightAndAlignment: { width: 28, height: 28, alignment: 'center' },
        }}
      />
    </div>
  )
}

// the phone's tab bar is this sheet. at rest it is the dock; a tap on a
// primary icon goes to that page, a drag up raises the page under the finger
// over the current one, and a tap on a raised page's icon lowers it again.
// each new raise request raises its pane.
export function HomeDockSheet({ current, raise }: { current: DockId; raise: { id: DockId } | undefined }) {
  const router = useRouter()
  const [detent, setDetent] = useState<Detent>(DOCK_MIN)
  const [view, setView] = useState<DockId>(current)
  const [mounted, setMounted] = useState<readonly DockId[]>([])
  const [raiseSeen, setRaiseSeen] = useState(raise)
  if (raise !== raiseSeen) {
    setRaiseSeen(raise)
    if (raise) {
      setView(raise.id)
      setDetent('large')
    }
  }
  const raised = detent !== DOCK_MIN
  // a pane mounts once raised, or on the touch-down that may drag it up
  if (raised && !mounted.includes(view)) setMounted([...mounted, view])
  const onPressStart = useCallback((item: DockItem) => {
    // at rest the touch-down picks the page a drag will raise; a tap navigates instead.
    if (detent !== DOCK_MIN) return
    setView(item.id)
    setMounted((list) => (list.includes(item.id) ? list : [...list, item.id]))
  }, [detent])
  const onPress = useCallback((item: DockItem) => {
    void One.Haptics.selection()
    if (!raised) {
      if (item.id === current) reselectTab(RESELECT_TAB[item.id])
      else router.navigate(item.href)
      return
    }
    if (item.id === view) setDetent(DOCK_MIN)
    else setView(item.id)
  }, [current, raised, router, view])
  const onDetent = useCallback((next: unknown) => setDetent(canonical(next as Detent)), [])
  return (
    <Swift.Sheet
      isPresented
      onIsPresentedChange={keepPresented}
      presentationDetents={DETENTS}
      selectedDetent={detent}
      onSelectedDetentChange={onDetent}
      interactiveDismissDisabled
      presentationBackgroundInteraction={{ enabledUpThrough: DOCK_MIN }}
      presentationDragIndicator="hidden"
      presentationContentInteraction="scrolls"
    >
      <div {...sheetPage} data-testid="next-dock-sheet">
        <div style={{ marginTop: BAR_TOP, marginBottom: BAR_BOTTOM }}>
          <DockRow selected={raised ? view : current} onPressStart={onPressStart} onPress={onPress} />
        </div>
        <div {...paneArea}>
          {mounted.map((id) => (
            <Activity key={id} mode={id === view ? 'visible' : 'hidden'}>
              <DockPane id={id} active={raised && id === view} />
            </Activity>
          ))}
        </div>
      </div>
    </Swift.Sheet>
  )
}

function DockPane({ id, active }: { id: DockId; active: boolean }) {
  switch (id) {
    case 'dashboard':
      return <WidgetDashboard active={active} />
    case 'tasks':
      return <BoardTasks active={active} warm />
    case 'code':
      return <CodeView active={active} warm />
    case 'fleet':
      return <FleetPane active={active} />
    case 'home':
      return <FeedList active={active} warm filter="all" />
  }
}

function FleetPane({ active }: { active: boolean }) {
  const machines = useFleetMachines(active)
  return <Fleet machines={machines} active={active} warm />
}

const sheetPage = style(column, fill)
const paneArea = style(column, fill)
const viewBar = style(row, {
  flexShrink: 0,
  height: VIEW_BAR_HEIGHT,
  alignItems: 'center',
  justifyContent: 'center',
  gap: 10,
  userSelect: 'none',
})
const viewButton = style(column, {
  position: 'relative',
  width: 56,
  height: VIEW_BAR_HEIGHT,
  borderRadius: 14,
  alignItems: 'center',
  justifyContent: 'center',
  userSelect: 'none',
  opacity: { default: 1, active: 0.5 },
  '--one-hit-slop-top': 10,
  '--one-hit-slop-bottom': 8,
  '--one-hit-slop-left': 5,
  '--one-hit-slop-right': 5,
})
const viewButtonSelected = style(viewButton, { backgroundColor: systemColor.tertiarySystemFill })
const VIEW_SYMBOL = { width: 28, height: 28 }
