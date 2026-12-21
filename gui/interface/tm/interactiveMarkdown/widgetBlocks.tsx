import { style, systemColor, useRouter, type Href } from 'one'
import * as UI from 'one/ui'
import { Children, useState, type ReactNode } from 'react'
import type { WidgetFreshness } from '~/features/widgets/widgetDisplay'
import { STACK_TINTS, type WidgetChartData, type WidgetMetricData, type WidgetRowAction, type WidgetRowData, type WidgetTone } from '~/features/widgets/widgetModel'
import { useSession } from '~/features/session/useSession'
import { CheckCircle2, ChevronDown, ChevronRight, ChevronUp, Clock, TriangleAlert, WifiOff } from '~/interface/icons/lucide'
import { openExternalUrl } from '~/interface/platform/siteActions'
import { column, fill, row, singleLine, textSize } from '~/interface/layout'
import { OverviewCard, OverviewStat, OverviewStats } from '../OverviewCard'
import { Segmented } from '../shellParts'
import { useWidgetInstance } from '../widgets/widgetData'
import { openDockRoute } from '../mobile/next/DockSheet'
import { rowTitleText, statusDetail, useWidgetAction, useWidgetOpen } from '../widgets/widgetTargets'

// web and macOS: the widget tags drawn with the overview card the tabs use,
// the twin of widgetBlocks.ios.tsx
const TONE = { accent: 'blue', positive: undefined, warning: 'orange', danger: 'red' } as const satisfies Record<WidgetTone, 'blue' | 'orange' | 'red' | undefined>
const TINT = { accent: systemColor.systemBlue, positive: systemColor.systemGreen, warning: systemColor.systemOrange, danger: systemColor.systemRed } as const
const stackTint = (index: number) => systemColor[STACK_TINTS[index % STACK_TINTS.length]!]

export function Widget({ size, title, to, children }: { size?: string; title?: string; symbol?: string; to?: string; children?: ReactNode }) {
  const instance = useWidgetInstance()
  const frame = instance?.frame ?? 'titled'
  const router = useRouter()
  const parts = Children.toArray(children).filter((child) => typeof child !== 'string')
  const freshness = instance?.freshness
  const compact = size === 'tiny' || size === 'small'
  const figures = (
    <>
      {freshness?.dim ? <div {...dimmed}>{parts}</div> : parts}
      {freshness && !compact ? <FreshnessLine freshness={freshness} /> : null}
    </>
  )
  // a placed widget sits on the page under its title; a page's own summary keeps its card
  const content = frame === 'titled' && title
    ? <div {...bare}>{figures}</div>
    : <OverviewCard stretch={compact}>{figures}</OverviewCard>
  if (frame === 'card') return <div {...cardBox}>{content}</div>
  if (frame === 'ground' || !title) return content
  const openTarget = useWidgetOpen()
  const target = instance?.definition.to
  const open = to
    ? () => (to.startsWith('https:') ? void openExternalUrl(to) : openDockRoute(to) || router.navigate(to as Href))
    : target ? () => openTarget(target) : undefined
  // tiny and small have no room for the line, so a non-fresh state marks the title
  const mark = compact && freshness && freshness.state !== 'fresh' && freshness.state !== 'waiting' ? freshness : undefined
  return (
    <div {...titled}>
      <UI.Button {...heading} onClick={open} aria-label={mark ? `${title}, ${mark.text}` : title}>
        {title}
        {mark ? <FreshnessIcon freshness={mark} /> : null}
      </UI.Button>
      {content}
    </div>
  )
}

function FreshnessIcon({ freshness }: { freshness: WidgetFreshness }) {
  const color = freshness.tone ? TINT[freshness.tone] : systemColor.secondaryLabel
  const Icon = freshness.symbol === 'clock' ? Clock : freshness.symbol === 'wifi.slash' ? WifiOff : TriangleAlert
  return <Icon size={14} color={color} />
}

function FreshnessLine({ freshness }: { freshness: WidgetFreshness }) {
  const color = freshness.tone ? TINT[freshness.tone] : freshness.state === 'offline' ? systemColor.secondaryLabel : systemColor.tertiaryLabel
  return (
    <div {...freshnessRow} data-testid={`widget-freshness:${freshness.state}`}>
      {freshness.symbol ? <FreshnessIcon freshness={freshness} /> : null}
      <span {...freshnessText} style={{ color }}>{freshness.text}</span>
    </div>
  )
}

export function WidgetChart({ value, legend }: { value: WidgetChartData; legend?: boolean }) {
  const instance = useWidgetInstance()
  const range = value.range
  if (instance?.redacted) return <ChartSkeleton />
  const selected = range?.options.find((option) => option.value === range.selection)
  const caption = selected ? `${value.caption} ${selected.label}` : value.caption
  return (
    <div {...chartBlock}>
      <div {...rangeRow}>
        <span {...sectionHeading}>{caption}</span>
        {range && instance ? (
          <Segmented
            accessibilityLabel={value.caption}
            options={range.options.map((option) => ({ value: option.value, label: option.short ?? option.label }))}
            value={range.selection}
            onChange={(next) => instance.setOption(range.option, next)}
          />
        ) : null}
      </div>
      <div {...chartRow}>
        <div {...hero}>
          <span {...heroCount}>{value.count}</span>
          <span {...heroUnit}>{value.unit}</span>
        </div>
        <Bars value={value} />
      </div>
      {legend && value.legend && value.legend.length > 1 ? (
        <div {...legendRow}>
          {value.legend.map((series) => (
            <div key={series.label} {...legendItem}>
              <div {...dot} style={{ backgroundColor: stackTint(series.color) }} />
              <span {...legendLabel}>{series.label}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

// stacked by series when the chart has more than one, else the busiest bin takes the accent
function Bars({ value }: { value: WidgetChartData }) {
  const totals = value.bins.map((bin) => bin.y)
  const peak = Math.max(0, ...totals)
  return (
    <div {...plot} aria-hidden>
      <div {...bars}>
        {value.bins.map((bin) => (
          <div key={bin.x} {...binColumn}>
            {bin.y <= 0 || !peak ? (
              <div {...emptyBar} />
            ) : value.stacks ? (
              value.stacks.map((stack, index) => {
                const count = Math.max(0, stack.bins[bin.x] ?? 0)
                return count ? (
                  <div key={index} {...segment} style={{ height: `${(count / peak) * 100}%`, backgroundColor: stackTint(stack.color) }} />
                ) : null
              })
            ) : (
              <div {...segment} style={{ height: `${Math.max(6, (bin.y / peak) * 100)}%`, backgroundColor: bin.y === peak ? 'var(--accent9)' : 'var(--color6)' }} />
            )}
          </div>
        ))}
      </div>
      {value.axis ? (
        <div {...axisRow}>
          {value.axis.map((label, index) => <span key={label + index} {...axisLabel}>{label}</span>)}
        </div>
      ) : null}
    </div>
  )
}

export function WidgetStats({ metrics }: { metrics: readonly WidgetMetricData[] }) {
  if (useWidgetInstance()?.redacted) return <StatsSkeleton count={metrics.length} />
  return (
    <OverviewStats>
      {metrics.map((metric) => (
        <OverviewStat key={metric.label} value={metric.value} label={metric.label} detail={metric.detail} tone={metric.tone ? TONE[metric.tone] : undefined} />
      ))}
    </OverviewStats>
  )
}

// one figure as a tiny widget's whole content
export function WidgetHero({ metric }: { metric: WidgetMetricData }) {
  if (useWidgetInstance()?.redacted) return <div {...bone} style={{ width: 96, height: 30 }} />
  return (
    <div {...hero}>
      <span {...heroCount} style={metric.tone ? { color: TINT[metric.tone] } : undefined}>{metric.value}</span>
      <span {...heroUnit}>{metric.label}</span>
    </div>
  )
}

export function WidgetRows({ rows, title, collapsed, empty }: { rows: readonly WidgetRowData[]; title?: string; collapsed?: boolean; empty?: string }) {
  const instance = useWidgetInstance()
  const [expanded, setExpanded] = useState(!collapsed)
  const size = instance?.size
  // in large a list follows the chart and figures, so a hairline sets it apart
  const divided = size === 'large'
  if (instance?.redacted) return <RowsSkeleton count={Math.min(rows.length, 3)} />
  if (!rows.length) {
    if (!empty || size !== 'large') return null
    return (
      <div {...(divided ? dividedBlock : column)}>
        {title ? <span {...sectionHeading}>{title}</span> : null}
        <span {...emptyText}>{empty}</span>
      </div>
    )
  }
  const list = (
    <div {...rowList}>
      {rows.map((entry) => <WidgetRow key={entry.id} entry={entry} compact={size === 'small'} />)}
    </div>
  )
  if (!title) return divided ? <div {...dividedBlock}>{list}</div> : list
  return (
    <div {...(divided ? dividedBlock : disclosure)}>
      <UI.Button {...disclosureToggle} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <span {...disclosureTitle}>{title}</span>
        {expanded ? <ChevronUp size={14} color="color10" /> : <ChevronDown size={14} color="color10" />}
      </UI.Button>
      {expanded ? list : null}
    </div>
  )
}

function WidgetRow({ entry, compact }: { entry: WidgetRowData; compact: boolean }) {
  const instance = useWidgetInstance()
  const open = useWidgetOpen()
  const action = useWidgetAction()
  const session = useSession(entry.session).session
  const title = rowTitleText(entry, session?.slug)
  const target = entry.open ?? (entry.session && instance?.openSession ? { session: entry.session } : undefined)
  const leading = entry.color !== undefined
    ? <div {...rowDot} style={{ backgroundColor: stackTint(entry.color) }} />
    : entry.tone ? <ToneIcon tone={entry.tone} /> : null
  const status = entry.tone && entry.color === undefined
  const detail = compact ? [entry.subtitle, entry.note && lowerFirst(entry.note)].filter(Boolean).join(', ') : undefined
  const body = (
    <div {...rowBody}>
      <div {...rowLine}>
        <span {...(status || compact ? rowTitleStrong : rowTitle)}>{title}</span>
        {!compact && !status && entry.subtitle ? <span {...rowSubtitleInline}>{entry.subtitle}</span> : null}
        {entry.trailing && !status ? <span {...rowTrailing}>{entry.trailing}</span> : null}
      </div>
      {status && statusDetail(entry) ? <span {...rowSubtitle}>{statusDetail(entry)}</span> : null}
      {compact && !status && detail ? <span {...rowSubtitle}>{detail}</span> : null}
      {!compact && entry.progress !== undefined ? (
        <div {...track}>
          <div {...trackFill} style={{ width: `${Math.max(4, Math.round(entry.progress * 100))}%` }} />
        </div>
      ) : null}
      {!compact && entry.note ? <span {...rowSubtitle}>{entry.note}</span> : null}
    </div>
  )
  const actions = entry.actions?.length ? (
    <div {...actionRow}>
      {entry.actions.map((item) => <ActionButton key={item.id} action={item} started={action.started(item)} onPress={() => action.start(item)} />)}
    </div>
  ) : null
  const content = (
    <>
      {leading ? <div {...(status ? iconSlot : dotSlot)}>{leading}</div> : null}
      {body}
      {actions ?? (target && status ? <ChevronRight size={14} color={systemColor.tertiaryLabel} /> : null)}
    </>
  )
  if (!target || actions) return <div {...rowBox}>{content}</div>
  return (
    <UI.Button {...rowButton} aria-label={entry.trailing ? `${title}, ${entry.trailing}` : title} onClick={() => open(target)}>
      {content}
    </UI.Button>
  )
}

function ActionButton({ action, started, onPress }: { action: WidgetRowAction; started: boolean; onPress: () => void }) {
  return (
    <UI.Button {...actionButton} disabled={started} onClick={onPress}>
      {started ? 'Started' : action.title}
    </UI.Button>
  )
}

function ToneIcon({ tone }: { tone: WidgetTone }) {
  const color = TINT[tone]
  if (tone === 'danger') return <TriangleAlert size={18} color={color} />
  if (tone === 'warning') return <Clock size={18} color={color} />
  return <CheckCircle2 size={18} color={color} />
}

const lowerFirst = (text: string) => text[0]!.toLowerCase() + text.slice(1)

function ChartSkeleton() {
  return (
    <div {...chartBlock}>
      <div {...bone} style={{ width: 140, height: 12 }} />
      <div {...chartRow}>
        <div {...bone} style={{ width: 110, height: 28 }} />
        <div {...skeletonPlot} />
      </div>
    </div>
  )
}

function StatsSkeleton({ count }: { count: number }) {
  return (
    <OverviewStats>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} {...skeletonStat}>
          <div {...bone} style={{ width: '45%', height: 18 }} />
          <div {...bone} style={{ width: '70%', height: 11 }} />
          <div {...bone} style={{ width: '50%', height: 11 }} />
        </div>
      ))}
    </OverviewStats>
  )
}

function RowsSkeleton({ count }: { count: number }) {
  return (
    <div {...rowList}>
      {Array.from({ length: count }, (_, index) => <div key={index} {...bone} style={{ width: `${70 - index * 12}%`, height: 14 }} />)}
    </div>
  )
}

// a page's summary card, inset from the list beside it
const cardBox = style(column, { padding: 'var(--c-space-3) var(--c-space-3) var(--c-space-2)' })
const titled = style(column, { gap: 'var(--c-space-2)', flexGrow: 1 })
const bare = style(column, { gap: 'var(--c-space-3)', flexGrow: 1 })
const heading = style(textSize[2], singleLine, row, {
  alignSelf: 'flex-start',
  alignItems: 'center',
  gap: 6,
  fontWeight: '600',
  color: 'var(--color11)',
})
const dimmed = style(column, { gap: 'var(--c-space-3)', opacity: 0.45 })
const freshnessRow = style(row, { alignItems: 'center', gap: 6 })
const freshnessText = style(textSize[2], singleLine, fill)
const sectionHeading = style(textSize[2], singleLine, { fontWeight: '600', color: 'var(--color10)' })
const chartBlock = style(column, { gap: 'var(--c-space-2)' })
const rangeRow = style(row, { alignItems: 'center', justifyContent: 'space-between', gap: 'var(--c-space-2)', minHeight: 28 })
const chartRow = style(row, { alignItems: 'flex-end', gap: 'var(--c-space-4)' })
const hero = style(row, { alignItems: 'baseline', gap: 'var(--c-space-1-5)', flexShrink: 0 })
const heroCount = style(textSize[8], { fontWeight: '700', fontVariant: 'tabular-nums' })
const heroUnit = style(textSize[3], singleLine, { color: 'var(--color10)' })
const plot = style(column, fill, { gap: 4, minWidth: 0 })
const bars = style(row, { height: 44, alignItems: 'flex-end', gap: 2 })
const binColumn = style(fill, { display: 'flex', flexDirection: 'column-reverse', height: '100%', minWidth: 0 })
const segment = style({ width: '100%', borderRadius: 1.5 })
const emptyBar = style({ width: '100%', height: 2, borderRadius: 1, backgroundColor: 'var(--color5)' })
const axisRow = style(row, { justifyContent: 'space-between' })
const axisLabel = style(textSize[1], singleLine, { color: systemColor.tertiaryLabel, fontVariant: 'tabular-nums' })
const legendRow = style(row, { flexWrap: 'wrap', columnGap: 'var(--c-space-3)', rowGap: 4 })
const legendItem = style(row, { alignItems: 'center', gap: 6 })
const dot = style({ width: 9, height: 9, borderRadius: 4.5, flexShrink: 0 })
const legendLabel = style(textSize[2], singleLine, { color: 'var(--color11)' })
const dividedBlock = style(column, {
  gap: 'var(--c-space-2)',
  paddingTop: 'var(--c-space-3)',
  borderTopWidth: 1,
  borderTopStyle: 'solid',
  borderTopColor: systemColor.separator,
})
const disclosure = style(column, { gap: 'var(--c-space-2)' })
const disclosureToggle = style(row, {
  alignItems: 'center',
  gap: 'var(--c-space-2)',
  paddingTop: 2,
  paddingBottom: 2,
  borderRadius: 'var(--c-radius-2)',
  backgroundColor: { default: 'transparent', hover: 'var(--color3)' },
})
const disclosureTitle = style(sectionHeading, fill)
const emptyText = style(textSize[2], { color: 'var(--color10)' })
const rowList = style(column, { gap: 8 })
const rowBox = style(row, { alignItems: 'center', gap: 10, paddingTop: 3, paddingBottom: 3, borderRadius: 'var(--c-radius-2)' })
const rowButton = style(rowBox, { backgroundColor: { default: 'transparent', hover: 'var(--color3)' } })
const dotSlot = style(column, { alignSelf: 'flex-start', height: 'var(--f-lineHeight-3)', justifyContent: 'center' })
const iconSlot = style(column, { alignSelf: 'center', width: 20, alignItems: 'center' })
const rowDot = style(dot)
const rowBody = style(column, fill, { gap: 3, minWidth: 0 })
const rowLine = style(row, { alignItems: 'baseline', gap: 'var(--c-space-2)' })
const rowTitle = style(textSize[3], singleLine, { flexShrink: 0, maxWidth: '60%', color: 'var(--color12)', fontWeight: '500' })
const rowTitleStrong = style(textSize[3], singleLine, fill, { color: 'var(--color12)', fontWeight: '600' })
const rowSubtitleInline = style(textSize[2], singleLine, fill, { color: 'var(--color10)' })
const rowSubtitle = style(textSize[2], singleLine, { color: 'var(--color10)' })
const rowTrailing = style(textSize[2], { marginLeft: 'auto', color: 'var(--color10)', fontVariant: 'tabular-nums', flexShrink: 0 })
const track = style(row, { height: 4, marginTop: 2, borderRadius: 2, backgroundColor: 'var(--color4)', overflow: 'hidden' })
const trackFill = style(column, { height: '100%', borderRadius: 2, backgroundColor: systemColor.systemBlue })
const actionRow = style(row, { gap: 'var(--c-space-2)', flexShrink: 0 })
const actionButton = style(textSize[2], {
  paddingLeft: 'var(--c-space-3)',
  paddingRight: 'var(--c-space-3)',
  minHeight: 28,
  borderRadius: 'var(--c-radius-3)',
  borderWidth: 1,
  borderStyle: 'solid',
  borderColor: systemColor.separator,
  color: 'var(--color12)',
  fontWeight: '500',
  backgroundColor: { default: 'var(--background)', hover: 'var(--color3)', active: 'var(--color4)', disabled: 'transparent' },
  opacity: { default: 1, disabled: 0.6 },
})
// the overview card's own translucent fill, a step stronger, so it reads in both appearances
const SKELETON = 'light-dark(rgba(0, 0, 0, 0.07), rgba(255, 255, 255, 0.09))'
const bone = style({ borderRadius: 6, backgroundColor: SKELETON })
const skeletonPlot = style(fill, { height: 44, borderRadius: 6, backgroundColor: SKELETON })
const skeletonStat = style(column, fill, { gap: 6 })
