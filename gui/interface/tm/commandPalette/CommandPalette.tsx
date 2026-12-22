import { style, useCommand, usePathname, useRouter } from 'one'
import * as UI from 'one/ui'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { appDiagnosticsReport, promptIssueReport } from '~/features/tm/issueReport'
import { isLive } from '~/features/tm/sessionView'
import { useTeamMachineConnection } from '~/features/tm/store'
import { setAppThemeId, THEME_PRESETS, useAppThemeId } from '~/theme/tintThemes'
import { Command, FileDiff, MessageCircle, MessageSquare, PanelLeft, PanelRight, Search, Terminal } from '~/interface/icons/lucide'
import { row, textSize } from '~/interface/layout'
import { openMessageHit, snippet, useMessageSearch } from '../MessageSearchResults'
import { overviewCardMatches, searchTerms } from '../overviewSearchModel'
import { relativeTime } from '../textUtils'
import { useShellOverviewCards } from '../useShellOverviewCards'
import { useWorkspaceWindow } from '../useWorkspaceWindow'
import { chatHref } from '../workspace/chats/chatUrl'
import { useCustomPanes } from '../workspace/paneRegistry'
import { navigateWorkspaceSection, workspaceCommandId, workspaceSections } from '../workspace/sections'
import { appleKeyboard, commandShortcut } from '../desktopCommands'
import {
  closeSideSplit,
  openInSideSplit,
  toggleActiveSplitPane,
  toggleBottomTerminal,
  toggleSideSplit,
  useSecondaryPane,
} from '../workspace/splitState'
import { filterFuzzy, fuzzyMatch, type FuzzyResult } from './fuzzy'
import { Palette, paletteKbd, type PaletteRow } from './Palette'

type PaletteEntry = {
  id: string
  group: 'Actions' | 'Navigate' | 'Themes' | 'Chats' | 'Messages'
  label: string
  detail?: string
  keywords?: string[]
  shortcut?: string
  // a message hit's age
  note?: string
  icon: 'command' | 'chat' | 'message' | 'terminal' | 'diff' | 'split' | 'sidebar'
  // keeps the palette open, as a retry does
  stay?: boolean
  run: () => void
  onSplit?: () => void
}

const splitActionBtn = style(row, {
  alignItems: 'center',
  gap: 4,
  height: 24,
  paddingInline: 7,
  borderRadius: 6,
  borderWidth: 0,
  backgroundColor: { default: 'light-dark(rgba(0, 0, 0, 0.05), rgba(255, 255, 255, 0.08))', hover: 'light-dark(rgba(0, 0, 0, 0.10), rgba(255, 255, 255, 0.15))' },
  color: 'var(--color11)',
  fontSize: 11,
  fontWeight: '500',
})

const COMMANDS_WHILE_SEARCHING = 3
const CHATS_WHILE_SEARCHING = 8
const CHATS_IDLE = 40
const MESSAGE_LIMIT = 8

const paletteNote = style(textSize[2], { color: 'var(--color10)' })

function EntryIcon({ kind }: { kind: PaletteEntry['icon'] }) {
  if (kind === 'chat') return <MessageSquare size={15} color="color10" />
  if (kind === 'message') return <MessageCircle size={15} color="color10" />
  if (kind === 'terminal') return <Terminal size={15} color="color10" />
  if (kind === 'diff') return <FileDiff size={15} color="color10" />
  if (kind === 'split') return <PanelRight size={15} color="color10" />
  if (kind === 'sidebar') return <PanelLeft size={15} color="color10" />
  return <Command size={15} color="color10" />
}

type WorkspaceCommandPaletteProps = {
  activeSessionId: string
  toggleSidebar: () => void
  openNewChat: () => void
}

// native toolbar items sit outside the command tree, so they open the mounted palette here
let openMounted: (() => void) | undefined
export const openSearch = () => openMounted?.()

export function WorkspaceCommandPalette(props: WorkspaceCommandPaletteProps) {
  const [open, setOpen] = useState(false)
  const openRef = useRef(false)
  const previousFocusRef = useRef<HTMLElement | null>(null)

  const close = useCallback((restoreFocus = true) => {
    openRef.current = false
    setOpen(false)
    const previous = previousFocusRef.current
    previousFocusRef.current = null
    if (restoreFocus && previous && typeof previous.focus === 'function') {
      requestAnimationFrame(() => previous.focus())
    }
  }, [])

  const openPalette = useCallback(() => {
    previousFocusRef.current =
      typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    openRef.current = true
    setOpen(true)
  }, [])

  const toggleOpen = useCallback(() => {
    if (openRef.current) close()
    else openPalette()
  }, [close, openPalette])

  useCommand('workspace.palette', toggleOpen)
  useCommand('workspace.search', openPalette)
  useEffect(() => {
    openMounted = openPalette
    return () => { openMounted = undefined }
  }, [openPalette])

  // mount the data subscriptions only while open so Zero updates never re-render a hidden palette
  return open ? <WorkspaceCommandPaletteDialog {...props} close={close} /> : null
}

function WorkspaceCommandPaletteDialog({
  activeSessionId,
  toggleSidebar,
  openNewChat,
  close,
}: WorkspaceCommandPaletteProps & { close: (restoreFocus?: boolean) => void }) {
  const [query, setQuery] = useState('')

  const router = useRouter()
  const pathname = usePathname()
  const openedPathRef = useRef(pathname)
  const openWindow = useWorkspaceWindow()
  const overview = useShellOverviewCards()
  const secondary = useSecondaryPane()
  const activeThemeId = useAppThemeId()
  const customPanes = useCustomPanes()
  const { readDiagnostics } = useTeamMachineConnection()

  useEffect(() => {
    if (pathname !== openedPathRef.current) close(false)
  }, [close, pathname])

  const apple = appleKeyboard()
  const mod = apple ? '⌘' : 'Ctrl+'

  const commands = useMemo<PaletteEntry[]>(() => {
    const alternateId = overview.cards.find((card) => card.sessionId !== activeSessionId)?.sessionId
    const actions: PaletteEntry[] = [
      {
        id: 'action:new-chat',
        group: 'Actions',
        label: 'New Chat',
        keywords: ['start', 'launch', 'session', 'agent'],
        shortcut: commandShortcut('chat.new'),
        icon: 'chat',
        run: openNewChat,
      },
      {
        id: 'action:split-toggle',
        group: 'Actions',
        label: secondary ? 'Close Split View' : 'Split View Side by Side',
        detail: secondary ? 'Return to single pane' : 'Open a second chat, terminal, or diff beside this chat',
        keywords: ['split', 'columns', 'side', 'pane', 'compare'],
        shortcut: commandShortcut('workspace.split.toggle'),
        icon: 'split',
        run: () => (secondary ? closeSideSplit() : toggleSideSplit(activeSessionId, alternateId)),
      },
      ...(secondary ? [{
        id: 'action:split-focus',
        group: 'Actions' as const,
        label: 'Switch Split Focus',
        detail: 'Move keyboard focus between primary and secondary panes',
        keywords: ['split', 'focus', 'pane', 'switch', 'keyboard'],
        shortcut: commandShortcut('workspace.split.focus'),
        icon: 'split' as const,
        run: toggleActiveSplitPane,
      }] : []),
      ...(secondary && (secondary.kind === 'share' || secondary.kind === 'chat') ? [{
        id: 'action:split-popout',
        group: 'Actions' as const,
        label: 'Open Split Pane in New Window',
        detail: secondary.kind === 'share' ? 'Pop this share out into its own window' : 'Pop this split chat out into its own window',
        keywords: ['split', 'window', 'pop', 'detach', 'share'],
        shortcut: commandShortcut('workspace.split.popout'),
        icon: 'split' as const,
        run: () => {
          if (secondary.kind === 'share') openWindow({ kind: 'share', id: secondary.shareId })
          else openWindow({ kind: 'chat', id: secondary.sessionId })
          closeSideSplit()
        },
      }] : []),
      {
        id: 'action:split-diff',
        group: 'Actions',
        label: 'Open Session Diffs in Split View',
        keywords: ['diff', 'git', 'changes', 'commits', 'review'],
        icon: 'diff',
        run: () => openInSideSplit({ kind: 'diff' }),
      },
      {
        id: 'action:split-add-custom',
        group: 'Actions',
        label: 'Pin Custom Split Pane',
        detail: 'Pin a Markdown doc or local WebView URL beside your active chat',
        keywords: ['custom', 'pane', 'markdown', 'webview', 'preview', 'pin'],
        icon: 'split',
        run: () => openInSideSplit({ kind: 'add-custom' }),
      },
      {
        id: 'action:bottom-terminal',
        group: 'Actions',
        label: 'Toggle Bottom Terminal',
        keywords: ['terminal', 'pty', 'shell', 'dock', 'console'],
        shortcut: commandShortcut('workspace.terminal.dock'),
        icon: 'terminal',
        run: toggleBottomTerminal,
      },
      {
        id: 'action:sidebar',
        group: 'Actions',
        label: 'Toggle Sidebar',
        keywords: ['sidebar', 'collapse', 'panel', 'list'],
        shortcut: commandShortcut('workspace.sidebar'),
        icon: 'sidebar',
        run: toggleSidebar,
      },
      {
        id: 'action:settings',
        group: 'Actions',
        label: 'Open Settings',
        keywords: ['preferences', 'theme', 'appearance', 'skin', 'accounts', 'cloud'],
        shortcut: `${mod},`,
        icon: 'command',
        run: () => openWindow({ kind: 'settings' }),
      },
      {
        id: 'action:report-issue',
        group: 'Actions',
        label: 'Report Issue',
        detail: 'Send what went wrong, with diagnostics, to the agents as a task',
        keywords: ['bug', 'feedback', 'problem', 'broken', 'diagnostics'],
        icon: 'command',
        run: () => {
          const state = readDiagnostics()
          promptIssueReport(appDiagnosticsReport(state), state.connection.status)
        },
      },
      ...customPanes.map((pane): PaletteEntry => ({
        id: `custom-pane:${pane.id}`,
        group: 'Actions',
        label: `Open Pane: ${pane.title}`,
        detail: pane.kind === 'webview' ? pane.source : 'Pinned Markdown pane',
        keywords: ['pane', 'custom', pane.kind, pane.title.toLowerCase()],
        icon: 'split',
        run: () => openInSideSplit({ kind: 'custom', paneId: pane.id }),
      })),
    ]

    const nav: PaletteEntry[] = workspaceSections.map((section) => ({
      id: `nav:${section.id}`,
      group: 'Navigate',
      label: `Go to ${section.label}`,
      keywords: [section.id, section.label.toLowerCase()],
      shortcut: commandShortcut(workspaceCommandId(section.id)),
      icon: 'command',
      run: () => void navigateWorkspaceSection(section.id, router.navigate),
    }))

    const themeEntries: PaletteEntry[] = THEME_PRESETS.map((preset) => ({
      id: `theme:${preset.id}`,
      group: 'Themes',
      label: `Theme: ${preset.name}`,
      detail: preset.id === activeThemeId ? `${preset.description}, active` : preset.description,
      keywords: ['theme', 'tint', 'color', 'appearance', preset.id, preset.name.toLowerCase()],
      icon: 'command',
      run: () => setAppThemeId(preset.id),
    }))

    return [...actions, ...nav, ...themeEntries]
  }, [activeSessionId, activeThemeId, customPanes, mod, openNewChat, openWindow, overview.cards, readDiagnostics, router, secondary, toggleSidebar])

  // typing puts a few commands that hold every typed word above the search results
  const commandResults = useMemo(() => {
    const terms = searchTerms(query)
    const matching = commands.filter((entry) => {
      const text = [entry.label, entry.detail, ...(entry.keywords ?? [])].join(' ').toLowerCase()
      return terms.every((term) => text.includes(term))
    })
    return filterFuzzy(matching, query, {
      text: (entry) => entry.label,
      keywords: (entry) => [entry.detail ?? '', ...(entry.keywords ?? [])],
      limit: terms.length ? COMMANDS_WHILE_SEARCHING : undefined,
    })
  }, [commands, query])

  // the same match the chats list used to filter by, ranked by how well the title matches
  const chatResults = useMemo<FuzzyResult<PaletteEntry>[]>(() => {
    const terms = searchTerms(query)
    const cards = terms.length ? overview.cards.filter((card) => overviewCardMatches(card, terms)) : overview.cards
    return cards
      .map((card) => {
        const title = card.session.title || card.session.slug || card.sessionId
        const match = terms.length ? fuzzyMatch(query, title) : null
        const live = isLive(card.session)
        const entry: PaletteEntry = {
          id: `session:${card.sessionId}`,
          group: 'Chats',
          label: title,
          detail: [card.session.slug, card.workspaceLabel, card.agentLabel, live ? 'live' : 'closed'].filter(Boolean).join(', '),
          icon: 'chat',
          run: () => void router.push(chatHref(card.sessionId), { scroll: false }),
          onSplit: () => openInSideSplit({ kind: 'chat', sessionId: card.sessionId }),
        }
        return { item: entry, score: match?.score ?? 0, ranges: match?.ranges ?? [] }
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, terms.length ? CHATS_WHILE_SEARCHING : CHATS_IDLE)
  }, [overview.cards, query, router])

  const messages = useMessageSearch(query, MESSAGE_LIMIT)
  const messageResults = useMemo<FuzzyResult<PaletteEntry>[]>(() => {
    if (!messages) return []
    const entries: PaletteEntry[] = messages.hits.map((hit) => ({
      id: `message:${hit.session_id}:${hit.seq ?? hit.ts_ms}`,
      group: 'Messages',
      label: hit.title || hit.session_id,
      detail: snippet(hit.text, messages.query),
      note: relativeTime(hit.ts_ms),
      icon: 'message',
      run: () => openMessageHit(hit, (id) => void router.push(chatHref(id), { scroll: false })),
      onSplit: () => openMessageHit(hit, (id) => openInSideSplit({ kind: 'chat', sessionId: id })),
    }))
    if (messages.state === 'error') {
      entries.push({ id: 'message:retry', group: 'Messages', label: 'Message search failed, retry', icon: 'message', stay: true, run: messages.retry })
    }
    return entries.map((item) => ({ item, score: 0, ranges: [] }))
  }, [messages, router])

  const results = [...commandResults, ...chatResults, ...messageResults]

  const execute = (entry: PaletteEntry, split = false) => {
    if (entry.stay) return entry.run()
    const keepsFocus = entry.id === 'action:sidebar' || entry.group === 'Themes'
    close(keepsFocus)
    if (split && entry.onSplit) entry.onSplit()
    else entry.run()
  }

  const byId = new Map(results.map((result) => [result.item.id, result.item]))
  // each command group stays together, in the order its best match ranks, above the chats and messages
  const groups = [...new Set(results.map((result) => result.item.group))]
  const rows: PaletteRow[] = groups.flatMap((group) => results.filter((result) => result.item.group === group)).map(({ item: entry, ranges }) => ({
    id: entry.id,
    title: entry.label,
    ranges,
    detail: entry.detail,
    group: entry.group,
    icon: <EntryIcon kind={entry.icon} />,
    trailing: (active) => (
      <>
        {entry.onSplit && active ? (
          <UI.Button
            {...splitActionBtn}
            aria-label={`Open ${entry.label} in split view`}
            onClick={(event) => {
              event.stopPropagation()
              execute(entry, true)
            }}
          >
            <PanelRight size={12} />
            <span>Split</span>
          </UI.Button>
        ) : null}
        {entry.shortcut ? <span {...paletteKbd}>{entry.shortcut}</span> : null}
        {entry.note ? <span {...paletteNote}>{entry.note}</span> : null}
      </>
    ),
  }))

  return (
    <Palette
      label="Command palette"
      testId="command-palette"
      placeholder="Search chats and messages, or run a command…"
      leading={<Search size={16} color="color10" />}
      query={query}
      onQueryChange={setQuery}
      rows={rows}
      empty={messages?.state === 'loading' ? 'Searching…' : `No matches for “${query}”`}
      onRun={(row, key) => execute(byId.get(row.id)!, key.altKey)}
      hints={['↑↓ Navigate', '↵ Open', `${apple ? '⌥↵' : 'Alt+↵'} Open in Split`]}
      close={close}
    />
  )
}
