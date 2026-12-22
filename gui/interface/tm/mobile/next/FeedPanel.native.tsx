import { One, useSafeAreaFrame, useSafeAreaInsets } from 'one'
import { iOS } from 'one/ios'
import * as UI from 'one/ui'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { downloadOrShareItem } from '~/features/share/shareDownload'
import { useFeedCleared } from '~/features/tm/feed/cleared'
import { isFeedCleared, type FeedEntry } from '~/features/tm/feed/model'
import { setFeedPinned } from '~/features/tm/feed/pins'
import { clearFeedEntry, saveFeedEntry, useFeedState } from '~/features/tm/feed/useFeed'
import { useTeamMachineConnectionValue } from '~/features/tm/store'
import { useSites } from '~/features/site/useSite'
import { openExternalUrl } from '~/interface/platform/siteActions'
import { displayPath } from '../../displayPath'
import { filterFeedEntries } from '../../feedPip'
import { FeedPipFace } from '../../feedPipFace.native'
import { DECK_ACTIONS_H, DECK_HEADER_H, DECK_SHEET_RADIUS } from '../../floatingPipStack'
import { MiniWebView } from '../../MiniWebView'
import { pipTileShadow } from '../../PipCardChrome.native'
import { PipCardFaceContext } from '../../PipCardFace.native'
import { PipControlBand } from '../../PipControlBand'
import { resolveSharePipOptions, shareFloatingSurface } from '../../sharePip'
import { relativeTime } from '../../textUtils'
import { useNowTick } from '../../useNowTick'
import { useShareQuickLook } from '../../useShareQuickLook.native'
import { closeFeedPanel, useFeedPanel } from './feedPanelState'
import { openFocusedChat } from './openFocusedChat'
import './feed-panel.css'

const CARD_W = 340
const CARD_GAP = 14
const EDGE = 16
const STAGGER_MS = 45
const ENTER_MS = 380
const CLOSE_MS = 180
const BLUR_INTENSITY = 60
const LIMIT = 60
const BLUR_FILL = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } as const

// the open Duo's feed, on top of the whole app: every share as the iPhone draws
// its card, side by side over the blurred window. a tap beside them closes it.
export const FeedPanel = memo(function FeedPanel() {
  const { open, entry } = useFeedPanel()
  const [mounted, setMounted] = useState(open)
  if (open && !mounted) setMounted(true)
  useEffect(() => {
    if (open || !mounted) return
    const timer = setTimeout(() => setMounted(false), CLOSE_MS)
    return () => clearTimeout(timer)
  }, [mounted, open])
  return mounted ? <FeedPanelRow closing={!open} opened={entry} /> : null
})

// apple's blur loses its blur while it is partly transparent, so its strength
// moves instead of its opacity.
function PanelBlur({ shown }: { shown: boolean }) {
  const [intensity, setIntensity] = useState(0)
  const current = useRef(0)
  useEffect(() => {
    const from = current.current
    const to = shown ? BLUR_INTENSITY : 0
    let start: number | undefined
    let frame = requestAnimationFrame(function step(now) {
      start ??= now
      const t = Math.min(1, (now - start) / (shown ? ENTER_MS : CLOSE_MS))
      current.current = from + (to - from) * (1 - (1 - t) ** 2)
      setIntensity(current.current)
      if (t < 1) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [shown])
  return <UI.Blur tint="systemThinMaterial" intensity={intensity} style={BLUR_FILL} />
}

function FeedPanelRow({ closing, opened }: { closing: boolean; opened?: FeedEntry }) {
  const { entries, loaded } = useFeedState()
  const cleared = useFeedCleared()
  const now = useNowTick(30_000, true)
  const insets = useSafeAreaInsets()
  const frame = useSafeAreaFrame()
  const row = useRef<HTMLDivElement>(null)
  const top = Math.max(insets.top, EDGE)
  const height = frame.height - top - Math.max(insets.bottom, EDGE)
  const face = useMemo(
    () => ({ width: CARD_W, headerH: DECK_HEADER_H, bodyH: height - DECK_HEADER_H - DECK_ACTIONS_H, compact: false }),
    [height],
  )
  // what needs you leads, then the newest. a card opened from elsewhere shows
  // even when it was cleared or is older than the feed reaches.
  const shown = useMemo(() => {
    const live = entries.filter((entry) => !isFeedCleared(entry, cleared) || entry.key === opened?.key)
    const needs = filterFeedEntries(live, cleared, 'needs-you')
    const needed = new Set(needs.map((entry) => entry.key))
    const ordered = [...needs, ...live.filter((entry) => !needed.has(entry.key))].slice(0, LIMIT)
    return opened && !ordered.some((entry) => entry.key === opened.key) ? [opened, ...ordered] : ordered
  }, [cleared, entries, opened])
  const stride = CARD_W + CARD_GAP
  const target = opened ? Math.max(0, shown.findIndex((entry) => entry.key === opened.key)) : 0
  const targetRef = useRef(target)
  targetRef.current = target
  const [first, setFirst] = useState(target)
  useLayoutEffect(() => {
    if (row.current) row.current.scrollLeft = targetRef.current * stride
    setFirst(targetRef.current)
  }, [opened?.key, stride])
  // building the cards takes several frames, so they build unseen and the
  // motion starts once they are on screen.
  const [ready, setReady] = useState(false)
  // a web view starting up holds the main thread, so pages wait for the motion.
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    if (!ready) return
    const timer = setTimeout(() => setSettled(true), ENTER_MS + STAGGER_MS * 2)
    return () => clearTimeout(timer)
  }, [ready])
  useEffect(() => {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setReady(true))
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  const visible = Math.ceil((frame.width - insets.left) / stride) + 1
  return (
    <div className="tm-feed-panel" data-ready={ready || undefined} data-closing={closing || undefined} data-testid="feed-panel">
      <div className="tm-feed-panel-blur" onClick={closeFeedPanel} aria-hidden>
        <PanelBlur shown={ready && !closing} />
      </div>
      <PipCardFaceContext.Provider value={face}>
        <div
          ref={row}
          className="tm-feed-panel-row"
          style={{
            gap: CARD_GAP,
            paddingTop: top,
            paddingLeft: insets.left + EDGE,
            paddingRight: insets.right + EDGE,
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) closeFeedPanel()
          }}
          onScroll={(event) => {
            const next = Math.max(0, Math.floor(event.currentTarget.scrollLeft / stride))
            if (next !== first) setFirst(next)
          }}
        >
          {shown.map((entry, index) => (
            <div
              key={entry.key}
              className="tm-feed-panel-card"
              style={{
                width: CARD_W,
                height,
                borderRadius: DECK_SHEET_RADIUS,
                boxShadow: pipTileShadow(1),
                animationDelay: `${Math.min(Math.max(index - target, 0), 5) * STAGGER_MS}ms`,
              }}
            >
              {index >= first - 1 && index <= first + visible ? (
                <FeedPanelCard entry={entry} time={relativeTime(entry.timestamp, now)} settled={settled} />
              ) : null}
            </div>
          ))}
          {loaded && shown.length === 0 ? (
            <iOS.ContentUnavailableView
              title="Nothing New"
              systemImage="tray"
              actions={[]}
              style={{ width: frame.width - insets.left - insets.right - EDGE * 2, height }}
            />
          ) : null}
        </div>
      </PipCardFaceContext.Provider>
    </div>
  )
}

const FeedPanelCard = memo(function FeedPanelCard({ entry, time, settled }: { entry: FeedEntry; time: string; settled: boolean }) {
  const connection = useTeamMachineConnectionValue()
  const item = entry.share
  const web = shareFloatingSurface(item) === 'web'
  const { sites } = useSites(web)
  const resolved = useMemo(
    () => (item ? resolveSharePipOptions({ connection, sites, item }) : undefined),
    [connection, item, sites],
  )
  const { open: quickLook, element } = useShareQuickLook()
  const url = item?.kind === 'url' ? item.url : undefined
  const words = [entry.question?.title, entry.question?.body || entry.body].filter(Boolean).join('\n\n')
  const copyText = (url ?? (item ? displayPath(item.path) : words))?.trim()
  const sessionId = entry.sessionId?.trim()
  const page = web && settled && resolved?.site ? (
    <MiniWebView
      url={item?.url || resolved.site.url}
      proxyUrl={resolved.proxyUrl}
      cloudSite={resolved.site}
      openLinksExternally
    />
  ) : null
  const footer = (
    <PipControlBand
      onCopy={copyText ? () => {
        void One.Clipboard.setString(copyText)
        void One.Haptics.impact('soft')
      } : undefined}
      onOpen={url ? () => void openExternalUrl(url)
        : item?.kind === 'file' ? () => void quickLook(item, resolved?.viewUrl)
        : undefined}
      openLabel={item?.kind === 'file' ? 'Open in Quick Look' : undefined}
      onSave={() => {
        void One.Haptics.selection()
        if (entry.saved) setFeedPinned(entry.key, false)
        else saveFeedEntry(entry.key, entry)
      }}
      saved={entry.saved}
      onDownload={item ? () => void downloadOrShareItem(item) : undefined}
      onMinimize={closeFeedPanel}
      onOpenChat={sessionId ? () => void openFocusedChat(sessionId) : undefined}
      onArchive={() => {
        void One.Haptics.impact('soft')
        clearFeedEntry(entry.key, entry)
      }}
      archiveLabel="Clear share"
    />
  )
  return (
    <>
      <FeedPipFace entry={entry} time={time} page={page} footer={footer} />
      {element}
    </>
  )
})
