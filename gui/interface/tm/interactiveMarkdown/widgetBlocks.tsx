import { style, useRouter, type Href } from 'one'
import * as UI from 'one/ui'
import { Children, useState, type ReactNode } from 'react'
import type { WidgetChartData, WidgetMetricData, WidgetRowData, WidgetTone } from '~/features/widgets/widgetModel'
import { useSession } from '~/features/session/useSession'
import { ChevronDown, ChevronUp } from '~/interface/icons/lucide'
import { column, fill, row, singleLine, textSize } from '~/interface/layout'
import { OverviewCard, OverviewHeadline, OverviewStat, OverviewStats } from '../OverviewCard'
import { Segmented } from '../shellParts'
import { useWidgetInstance } from '../widgets/widgetData'

// web and macOS: the widget tags drawn with the overview card the tabs use,
// the twin of widgetBlocks.ios.tsx
const TONE = { accent: 'blue', positive: undefined, warning: 'orange', danger: 'red' } as const satisfies Record<WidgetTone, 'blue' | 'orange' | 'red' | undefined>

export function Widget({ title, to, children }: { size?: string; title?: string; symbol?: string; to?: string; children?: ReactNode }) {
  const frame = useWidgetInstance()?.frame ?? 'titled'
  const router = useRouter()
  const parts = Children.toArray(children).filter((child) => typeof child !== 'string')
  if (frame === 'card') return <div {...cardBox}><OverviewCard>{parts}</OverviewCard></div>
  if (frame === 'ground' || !title) return <OverviewCard>{parts}</OverviewCard>
  return (
    <div {...titled}>
      <UI.Button {...heading} onClick={to ? () => router.navigate(to as Href) : undefined}>
        {title}
      </UI.Button>
      <OverviewCard>{parts}</OverviewCard>
    </div>
  )
}

export function WidgetChart({ value }: { value: WidgetChartData }) {
  const instance = useWidgetInstance()
  const range = value.range
  if (!range || !instance) return <OverviewHeadline caption={value.caption} count={value.count} unit={value.unit} bins={value.bins} />
  const selected = range.options.find((option) => option.value === range.selection)
  return (
    <>
      <div {...rangeRow}>
        <span {...sectionHeading}>{`${value.caption} ${selected?.label ?? ''}`}</span>
        <Segmented
          accessibilityLabel={value.caption}
          options={range.options.map((option) => ({ value: option.value, label: option.short ?? option.label }))}
          value={range.selection}
          onChange={(next) => instance.setOption(range.option, next)}
        />
      </div>
      <OverviewHeadline caption="" count={value.count} unit={value.unit} bins={value.bins} />
    </>
  )
}

export function WidgetStats({ metrics }: { metrics: readonly WidgetMetricData[] }) {
  return (
    <OverviewStats>
      {metrics.map((metric) => (
        <OverviewStat key={metric.label} value={metric.value} label={metric.label} tone={metric.tone ? TONE[metric.tone] : undefined} />
      ))}
    </OverviewStats>
  )
}

export function WidgetRows({ rows, title, collapsed }: { rows: readonly WidgetRowData[]; title?: string; collapsed?: boolean }) {
  const [expanded, setExpanded] = useState(!collapsed)
  if (!rows.length) return null
  const list = (
    <div {...rowList}>
      {rows.map((entry) => <WidgetRow key={entry.id} entry={entry} />)}
    </div>
  )
  if (!title) return list
  return (
    <div {...disclosure}>
      <UI.Button {...disclosureToggle} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <span {...sectionHeading}>{title}</span>
        {expanded ? <ChevronUp size={14} color="color10" /> : <ChevronDown size={14} color="color10" />}
      </UI.Button>
      {expanded ? list : null}
    </div>
  )
}

function WidgetRow({ entry }: { entry: WidgetRowData }) {
  const openSession = useWidgetInstance()?.openSession
  const session = useSession(entry.session).session
  const title = session?.slug ?? entry.title
  const content = (
    <>
      <div {...rowLine}>
        <span {...rowTitle}>{title}</span>
        {entry.trailing ? <span {...rowTrailing}>{entry.trailing}</span> : null}
      </div>
      {entry.progress === undefined ? null : (
        <div {...track}>
          <div {...trackFill} style={{ width: `${Math.max(4, Math.round(entry.progress * 100))}%` }} />
        </div>
      )}
    </>
  )
  const id = entry.session
  if (!id || !openSession) return <div {...rowBox}>{content}</div>
  return (
    <UI.Button {...rowButton} aria-label={entry.trailing ? `${title}, ${entry.trailing}` : title} onClick={() => openSession(id)}>
      {content}
    </UI.Button>
  )
}

// a page's summary card, inset from the list beside it
const cardBox = style(column, { padding: 'var(--c-space-3) var(--c-space-3) var(--c-space-2)' })
const titled = style(column, { gap: 'var(--c-space-2)' })
const heading = style(textSize[2], singleLine, {
  alignSelf: 'flex-start',
  fontWeight: '600',
  color: 'var(--color11)',
})
const sectionHeading = style(textSize[1], singleLine, { fontWeight: '600', color: 'var(--color10)' })
const rangeRow = style(row, { alignItems: 'center', justifyContent: 'space-between', gap: 'var(--c-space-2)' })
const disclosure = style(column, { gap: 'var(--c-space-2)' })
const disclosureToggle = style(row, {
  alignItems: 'center',
  justifyContent: 'space-between',
  paddingTop: 2,
  paddingBottom: 2,
  borderRadius: 'var(--c-radius-2)',
  backgroundColor: { default: 'transparent', hover: 'var(--color3)' },
})
const rowList = style(column, { gap: 6 })
const rowBox = style(column, { gap: 4, paddingTop: 3, paddingBottom: 3, borderRadius: 'var(--c-radius-2)' })
const rowButton = style(rowBox, { backgroundColor: { default: 'transparent', hover: 'var(--color3)' } })
const rowLine = style(row, { alignItems: 'center', justifyContent: 'space-between', gap: 'var(--c-space-2)' })
const rowTitle = style(textSize[2], fill, singleLine, { color: 'var(--color12)', fontWeight: '500' })
const rowTrailing = style(textSize[1], { color: 'var(--color10)', fontVariant: 'tabular-nums', flexShrink: 0 })
const track = style(row, { height: 4, borderRadius: 2, backgroundColor: 'var(--color4)', overflow: 'hidden' })
const trackFill = style(column, { height: '100%', borderRadius: 2, backgroundColor: 'var(--accent9)' })
