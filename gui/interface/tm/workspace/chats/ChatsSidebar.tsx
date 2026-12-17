import { memo, useCallback, useRef, useState } from 'react'
import { style, useRouter } from 'one'
import { Android } from 'one/android'
import { useMacStartupSettled } from '~/features/tm/macLaunchState'
import { IS_ANDROID, IS_MACOS } from '~/features/tm/platform'
import { isLive } from '~/features/tm/sessionView'
import { useTeamMachineConnection, useTeamMachineSessions } from '~/features/tm/store'
import { useAppSkinId } from '~/interface/skins/skinPref'
import { Search } from '~/interface/icons/lucide'
import { column, fill, row } from '~/interface/layout'
import { ChatsHeader } from './ChatsHeader'
import { OverviewGrid } from '../../OverviewGrid'
import { ChatNoticeCard, ConnectionNoticeRow, useConnectionNotice } from '../../ConnectionNotice'
import { TaskSlotsSheet } from '../../TaskSlotsSheet'
import { useShellOverviewCards } from '../../useShellOverviewCards'
import { useStaffedLanes } from '../../useStaffedLanes'
import { useNeedsAttention } from '../../useNeedsAttention'
import { MessageSearchResults } from '../../MessageSearchResults'
import { useWorkspaceWindow } from '~/interface/tm/useWorkspaceWindow'
import type { MenuAction } from '../../menuActions'
import { useStableCallback } from '../../useStableCallback'
import { useSessionMenuActionsBuilder } from '../../SessionMenu'
import { useWorkspaceInsets } from '../insets'
import type { SectionProps } from '../sections'
import { openInSideSplit } from '../splitState'
import { activeChatRouteId, activeChatSelection, setChatScrubbing } from '../workspaceSignals'
import type { RetroRefreshHandle } from '../../RetroTimelineRefresh'

// the wide layouts search from the command palette; a phone width or Android filters in place
const chatSearchWrap = style(column, {
  padding: '0 12px 8px',
  flexShrink: 0,
})

const chatSearchRow = style(row, {
  height: 28,
  alignItems: 'center',
  gap: 8,
  paddingInline: 10,
})

const webChatSearchBox = style(chatSearchRow, {
  height: 30,
  borderRadius: 999,
  backgroundColor: 'light-dark(rgba(0, 0, 0, 0.05), rgba(255, 255, 255, 0.06))',
})

// a material search bar: a full height pill with body sized text
const androidChatSearchBox = style(chatSearchRow, {
  height: 48,
  borderRadius: 24,
  gap: 12,
  paddingInline: 16,
  backgroundColor: 'var(--color3)',
})

const chatSearchInput = style(fill, {
  height: 24,
  minWidth: 0,
  backgroundColor: 'transparent',
  borderWidth: 0,
  outline: 'none',
  padding: 0,
  fontSize: 13,
  color: 'var(--color12)',
})

const chatPane = style(column, fill, { position: 'relative', minHeight: 0 })
const chatListFrame = style(column, fill, { minHeight: 0, overflow: 'hidden' })

export const ChatsSidebar = memo(function ChatsSidebar({ onOpenSession: onSelect }: SectionProps) {
  const { cards, recentlyClosedCards } = useShellOverviewCards()
  const { wide, nativeSplit, top, active: focused = true } = useWorkspaceInsets()
  const retro = useAppSkinId() === 'retro'
  const { reconnect } = useTeamMachineConnection()
  const refreshRef = useRef<RetroRefreshHandle>(null)
  const showHeader = !wide
  const inlineSearch = !wide || IS_ANDROID
  const [searchQuery, setSearchQuery] = useState('')
  const router = useRouter()
  const openWindow = useWorkspaceWindow()
  const startupSettled = useMacStartupSettled()
  const { rows } = useTeamMachineSessions(focused)
  const { tasks, lanes: slotLanes } = useStaffedLanes(rows, focused && startupSettled)
  const [slotsEditor, setSlotsEditor] = useState<{ laneId: string; seatNumber?: number }>()
  const slotLane = slotsEditor && tasks.find((task) => task.id === slotsEditor.laneId)
  const openSlotsEditor = useCallback((laneId: string, seatNumber?: number) => {
    setSlotsEditor({ laneId, seatNumber })
  }, [])
  const openDetachedChat = useCallback((id: string) => openWindow({ kind: 'chat', id }), [openWindow])
  const live = cards.filter((card) => isLive(card.session)).length
  const pointerInListRef = useRef(false)
  const attention = useNeedsAttention(cards, activeChatSelection, pointerInListRef)
  const flushHeldAttention = attention.flushHeld
  const handleListPointerEnter = useCallback(() => {
    pointerInListRef.current = true
  }, [])
  const handleListPointerLeave = useCallback(() => {
    pointerInListRef.current = false
    flushHeldAttention()
  }, [flushHeldAttention])
  const attentionMenuActions = attention.getMenuActions
  const buildSessionMenuActions = useSessionMenuActionsBuilder()
  const getSidebarMenuActions = useStableCallback((session: Parameters<typeof buildSessionMenuActions>[0]): MenuAction[] => {
    const actions: MenuAction[] = []
    const triage = attentionMenuActions(session)
    if (triage?.length) actions.push({ kind: 'section', id: 'attention', items: triage })
    const windowActions: MenuAction[] = []
    if (wide) {
      windowActions.push({
        id: 'open-in-split',
        title: 'Open in Split View',
        icon: 'rectangle.split.2x1',
        onSelect: () => openInSideSplit({ kind: 'chat', sessionId: session.id }),
      })
    }
    if (IS_MACOS) {
      windowActions.push({
        id: 'open-in-window',
        title: 'Open in New Window',
        icon: 'macwindow.badge.plus',
        onSelect: () => openDetachedChat(session.id),
      })
    }
    if (windowActions.length) actions.push({ kind: 'section', id: 'window-actions', items: windowActions })
    actions.push(...buildSessionMenuActions(session))
    return actions
  })
  const listTopInset = !retro && (nativeSplit || wide) ? top : 0
  return (
    <div {...chatPane}>
      {(retro || (showHeader && !IS_MACOS)) && (
        <ChatsHeader live={live} top={retro && nativeSplit ? top : undefined} onRefresh={retro ? () => refreshRef.current?.start() : undefined} />
      )}
      {inlineSearch && (
        <div {...chatSearchWrap} style={!wide && top ? { paddingTop: top + 4 } : undefined}>
          <ChatSearchField query={searchQuery} onChange={setSearchQuery} />
        </div>
      )}
      {!cards.length && <EmptyListNotice inset={listTopInset} />}
      {inlineSearch && <MessageSearchResults query={searchQuery} onOpenSession={onSelect} />}
      <div {...chatListFrame} onPointerEnter={handleListPointerEnter} onPointerLeave={handleListPointerLeave}>
        <OverviewGrid
          active={focused}
          cards={cards}
          recentlyClosedCards={recentlyClosedCards}
          attention={attention.entries}
          getSessionMenuActions={getSidebarMenuActions}
          selection={activeChatSelection}
          committedSelection={activeChatRouteId}
          onScrubActiveChange={setChatScrubbing}
          onSelectSession={onSelect}
          onOpenSession={onSelect}
          onDoubleTapSession={IS_MACOS ? openDetachedChat : undefined}
          hideFilterRow={!IS_ANDROID}
          searchQuery={searchQuery}
          slotLanes={slotLanes}
          onConfigureSlots={openSlotsEditor}
          topInset={listTopInset}
          bottomInset={0}
          onRefresh={retro ? reconnect : undefined}
          refreshRef={retro ? refreshRef : undefined}
          publishMainOrder
        />
      </div>
      {slotLane && slotsEditor ? (
        <TaskSlotsSheet
          lane={slotLane}
          tasks={tasks}
          sessions={rows}
          seatNumber={slotsEditor.seatNumber}
          open
          onClose={() => setSlotsEditor(undefined)}
          onOpenTask={(id) => {
            setSlotsEditor(undefined)
            router.push({ pathname: '/task/[id]', params: { id } })
          }}
          onOpenSession={(id) => {
            setSlotsEditor(undefined)
            onSelect(id)
          }}
        />
      ) : null}
    </div>
  )
})

function ChatSearchField({ query, onChange }: { query: string; onChange: (query: string) => void }) {
  const label = 'Search chats'
  return (
    <div {...(IS_ANDROID ? androidChatSearchBox : webChatSearchBox)}>
      <Search size={IS_ANDROID ? 20 : 14} color="color10" />
      <input
        {...chatSearchInput}
        style={IS_ANDROID ? ANDROID_SEARCH_TEXT : undefined}
        type="search"
        aria-label={label}
        placeholder={label}
        value={query}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
      {IS_ANDROID && query ? (
        <Android.IconButton accessibilityLabel="Clear search" style={ANDROID_CLEAR} onClick={() => onChange('')}>
          <Android.Icon name="close" size={20} />
        </Android.IconButton>
      ) : null}
    </div>
  )
}

const ANDROID_SEARCH_TEXT = { height: 40, fontSize: 16 }
const ANDROID_CLEAR = { width: 40, height: 40, marginRight: -8 }

// with nothing synced, the list says why it is empty instead of staying blank
function EmptyListNotice({ inset }: { inset: number }) {
  const notice = useConnectionNotice()
  if (!notice) return null
  return (
    <div {...emptyListNotice} style={{ paddingTop: inset + 8 }}>
      <ChatNoticeCard><ConnectionNoticeRow notice={notice} stacked /></ChatNoticeCard>
    </div>
  )
}

const emptyListNotice = style({ paddingInline: 12, paddingBottom: 8 })
