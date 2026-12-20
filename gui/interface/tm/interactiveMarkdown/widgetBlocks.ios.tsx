import { style, systemColor, useRouter, type Href, type SFSymbolName } from 'one'
import { iOS } from 'one/ios'
import { Children, Fragment, useState, type ReactNode } from 'react'
import type { WidgetFreshness } from '~/features/widgets/widgetDisplay'
import { STACK_TINTS, type WidgetChartData, type WidgetMetricData, type WidgetRowData, type WidgetTone } from '~/features/widgets/widgetModel'
import { useSession } from '~/features/session/useSession'
import { openExternalUrl } from '~/interface/platform/siteActions'
import { column, fill, row, singleLine } from '~/interface/layout'
import { InsetListRow } from '../mobile/next/InsetListRow.native'
import { OverviewChart, OverviewStat, OverviewStats } from '../mobile/next/OverviewStats.native'
import { useWidgetInstance } from '../widgets/widgetData'
import { rowTitleText, statusDetail, useWidgetAction, useWidgetOpen } from '../widgets/widgetTargets'

const Swift = iOS

const TONE_TINT = { accent: 'systemBlue', positive: 'systemGreen', warning: 'systemOrange', danger: 'systemRed' } as const satisfies Record<WidgetTone, keyof typeof systemColor>
const TONE_SYMBOL = {
  accent: 'checkmark.circle.fill',
  positive: 'checkmark.circle.fill',
  warning: 'clock',
  danger: 'exclamationmark.triangle.fill',
} as const satisfies Record<WidgetTone, SFSymbolName>
const stackTint = (index: number) => systemColor[STACK_TINTS[index % STACK_TINTS.length]!]

// tiny and small hold a fixed height so two side by side line up before and after values arrive
const COMPACT_HEIGHT: Record<string, number> = { tiny: 76, small: 170 }

export function Widget({ size, title, symbol, to, children }: { size?: string; title?: string; symbol?: string; to?: string; children?: ReactNode }) {
  const instance = useWidgetInstance()
  const frame = instance?.frame ?? 'titled'
  const router = useRouter()
  const parts = Children.toArray(children).filter((child) => typeof child !== 'string')
  const freshness = instance?.freshness
  const openTarget = useWidgetOpen()
  const target = instance?.definition.to
  const open = to
    ? () => (to.startsWith('https:') ? void openExternalUrl(to) : router.navigate(to as Href))
    : target ? () => openTarget(target) : undefined
  if (frame === 'ground') {
    // a page's own summary sits on its ground, a hairline between its parts
    return (
      <div {...ground}>
        {parts.map((part, index) => (
          <Fragment key={index}>
            {index ? <div {...divider} /> : null}
            {part}
          </Fragment>
        ))}
      </div>
    )
  }
  const figures = freshness?.dim ? <div {...dimmed}>{parts}</div> : parts
  const compactHeight = size ? COMPACT_HEIGHT[size] : undefined
  if (compactHeight !== undefined && frame === 'titled') {
    // tiny and small carry their title inside the card, with a non-fresh state marking it
    const mark = freshness && freshness.state !== 'fresh' && freshness.state !== 'waiting' ? freshness : undefined
    const inner = (
      <>
        <div {...compactHeading}>
          {symbol ? <Swift.Image systemName={symbol as SFSymbolName} swiftStyle={COMPACT_SYMBOL} /> : null}
          <div {...compactTitle}>{title}</div>
          {mark ? <FreshnessSymbol freshness={mark} /> : null}
        </div>
        {figures}
      </>
    )
    const label = mark ? `${title}, ${mark.text}` : title
    return open ? (
      <button type="button" {...compactButton} style={{ height: compactHeight }} aria-label={label} onClick={open}>{inner}</button>
    ) : (
      <div {...compactCard} style={{ height: compactHeight }} aria-label={label}>{inner}</div>
    )
  }
  const body = (
    <div {...cardBody}>
      {figures}
      {freshness ? <FreshnessLine freshness={freshness} /> : null}
    </div>
  )
  if (frame === 'card') {
    return (
      <div {...cardWrap}>
        <InsetListRow first last gap={0} paddingBlock={14}>{body}</InsetListRow>
      </div>
    )
  }
  return (
    <div {...titled}>
      {title ? (
        <button type="button" {...heading} aria-label={open ? `Open ${title}` : title} onClick={open}>
          {symbol ? <Swift.Image systemName={symbol as SFSymbolName} swiftStyle={HEADING_SYMBOL} /> : null}
          <div {...headingTitle}>{title}</div>
          {open ? <Swift.Image systemName="chevron.right" swiftStyle={HEADING_CHEVRON} /> : null}
        </button>
      ) : null}
      <div {...titledCard}>{body}</div>
    </div>
  )
}

function FreshnessSymbol({ freshness }: { freshness: WidgetFreshness }) {
  if (!freshness.symbol) return null
  const tint = freshness.tone ? systemColor[TONE_TINT[freshness.tone]] : systemColor.secondaryLabel
  return <Swift.Image systemName={freshness.symbol} swiftStyle={{ font: 'subheadline', foregroundStyle: tint }} />
}

function FreshnessLine({ freshness }: { freshness: WidgetFreshness }) {
  const color = freshness.tone
    ? systemColor[TONE_TINT[freshness.tone]]
    : freshness.state === 'offline' ? systemColor.secondaryLabel : systemColor.tertiaryLabel
  return (
    <div {...freshnessRow} data-testid={`widget-freshness:${freshness.state}`}>
      <FreshnessSymbol freshness={freshness} />
      <div {...freshnessText} style={{ color }}>{freshness.text}</div>
    </div>
  )
}

export function WidgetChart({ value, legend }: { value: WidgetChartData; legend?: boolean }) {
  const instance = useWidgetInstance()
  const range = value.range
  if (instance?.redacted) {
    return (
      <div {...skeletonChart}>
        <div {...bone} style={{ width: 120, height: 13 }} />
        <div {...bone} style={{ width: 110, height: 28 }} />
        <div {...bone} style={{ height: 56 }} />
      </div>
    )
  }
  return (
    <div {...chartBlock}>
      <OverviewChart
        caption={value.caption}
        count={value.count}
        unit={value.unit}
        bins={value.bins}
        stacks={value.stacks}
        axis={value.axis}
        range={range && instance ? { options: range.options, selection: range.selection, onSelect: (next) => instance.setOption(range.option, next) } : undefined}
      />
      {legend && value.legend && value.legend.length > 1 ? (
        <div {...legendRow}>
          {value.legend.map((series) => (
            <div key={series.label} {...legendItem}>
              <div {...dot} style={{ backgroundColor: stackTint(series.color) }} />
              <div {...legendLabel}>{series.label}</div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export function WidgetStats({ metrics }: { metrics: readonly WidgetMetricData[] }) {
  if (useWidgetInstance()?.redacted) {
    return (
      <OverviewStats>
        {metrics.map((metric) => (
          <div key={metric.label} {...skeletonStat}>
            <div {...bone} style={{ width: '50%', height: 18 }} />
            <div {...bone} style={{ width: '75%', height: 11 }} />
            <div {...bone} style={{ width: '55%', height: 11 }} />
          </div>
        ))}
      </OverviewStats>
    )
  }
  return (
    <OverviewStats>
      {metrics.map((metric) => (
        <OverviewStat key={metric.label} value={metric.value} label={metric.label} detail={metric.detail} tint={metric.tone ? TONE_TINT[metric.tone] : undefined} />
      ))}
    </OverviewStats>
  )
}

// one figure as a tiny widget's whole content
export function WidgetHero({ metric }: { metric: WidgetMetricData }) {
  if (useWidgetInstance()?.redacted) return <div {...bone} style={{ width: 96, height: 28 }} />
  return (
    <div {...heroRow}>
      <div {...heroValue} style={metric.tone ? { color: systemColor[TONE_TINT[metric.tone]] } : undefined}>{metric.value}</div>
      <div {...heroLabel}>{metric.label}</div>
    </div>
  )
}

export function WidgetRows({ rows, title, collapsed, empty }: { rows: readonly WidgetRowData[]; title?: string; collapsed?: boolean; empty?: string }) {
  const instance = useWidgetInstance()
  const active = instance?.active ?? true
  const size = instance?.size
  const [expanded, setExpanded] = useState(!collapsed)
  // in large a list follows the chart and figures, so a hairline sets it apart
  const lead = size === 'large' ? <div {...divider} /> : null
  if (instance?.redacted) {
    return (
      <div {...rowsColumn}>
        {rows.slice(0, 3).map((entry, index) => <div key={entry.id} {...bone} style={{ width: `${70 - index * 12}%`, height: 15 }} />)}
      </div>
    )
  }
  if (!rows.length) {
    if (!empty || size !== 'large') return null
    return (
      <>
        {lead}
        <div {...rowsColumn}>
          {title ? <div {...rowTitle}>{title}</div> : null}
          <div {...rowSubtitle}>{empty}</div>
        </div>
      </>
    )
  }
  if (title) {
    return (
      <>
        {lead}
        <Swift.DisclosureGroup label={title} isExpanded={expanded} onIsExpandedChange={setExpanded}>
          {rows.map((entry) => <NativeRow key={entry.id} entry={entry} active={active && expanded} />)}
        </Swift.DisclosureGroup>
      </>
    )
  }
  const compact = size === 'small'
  return (
    <>
      {lead}
      <div {...(compact ? compactRows : rowsColumn)}>
        {rows.map((entry, index) => (
          <Fragment key={entry.id}>
            {index && !compact ? <div {...rowDivider} /> : null}
            <StatusRow entry={entry} compact={compact} />
          </Fragment>
        ))}
      </div>
    </>
  )
}

// a channel or legend row: a series dot, the title and its version, an age, and in-flight progress
function StatusRow({ entry, compact }: { entry: WidgetRowData; compact: boolean }) {
  const open = useWidgetOpen()
  const target = entry.open
  const detail = compact ? [entry.subtitle, entry.note && entry.note[0]!.toLowerCase() + entry.note.slice(1)].filter(Boolean).join(', ') : undefined
  const content = (
    <>
      <div {...statusLine}>
        {entry.color === undefined ? null : <div {...dot} style={{ backgroundColor: stackTint(entry.color) }} />}
        <div {...(compact ? compactTitleText : rowTitle)}>{entry.title}</div>
        {compact ? null : entry.subtitle ? <div {...rowSubtitleInline}>{entry.subtitle}</div> : <div {...fillSpace} />}
        {entry.trailing ? <div {...rowTrailing}>{entry.trailing}</div> : null}
      </div>
      {compact && detail ? <div {...indented}><div {...compactSubtitle}>{detail}</div></div> : null}
      {!compact && entry.progress !== undefined ? (
        <div {...indented}>
          <Swift.ProgressView value={entry.progress} total={1} swiftStyle={PROGRESS} />
        </div>
      ) : null}
      {!compact && entry.note ? <div {...indented}><div {...rowSubtitle}>{entry.note}</div></div> : null}
    </>
  )
  if (!target) return <div {...statusRow} style={compact ? COMPACT_ROW : undefined}>{content}</div>
  return (
    <button type="button" {...statusButton} style={compact ? COMPACT_ROW : undefined} aria-label={entry.trailing ? `${entry.title}, ${entry.trailing}` : entry.title} onClick={() => open(target)}>
      {content}
    </button>
  )
}

// a row inside a disclosure, drawn in SwiftUI: a status symbol, two lines, and its actions or a chevron
function NativeRow({ entry, active }: { entry: WidgetRowData; active: boolean }) {
  const session = useSession(active && entry.session ? entry.session : undefined).session
  const open = useWidgetOpen()
  const action = useWidgetAction()
  const title = rowTitleText(entry, session?.slug)
  const target = entry.open
  // a status row carries its age on the second line, leaving the width to its title and actions
  const status = entry.tone !== undefined
  const detail = status ? statusDetail(entry) : entry.subtitle
  const line = (
    <Swift.HStack spacing={12}>
      {entry.tone ? <Swift.Image systemName={TONE_SYMBOL[entry.tone]} swiftStyle={{ font: 'title3', foregroundStyle: systemColor[TONE_TINT[entry.tone]] }} /> : null}
      <Swift.VStack alignment="leading" spacing={2}>
        <Swift.Text text={title} swiftStyle={{ lineLimitWithOptionalInt: 1 }} />
        {detail ? <Swift.Text text={detail} swiftStyle={ROW_SECONDARY} /> : null}
      </Swift.VStack>
      <Swift.Spacer />
      {entry.trailing && !status ? <Swift.Text text={entry.trailing} swiftStyle={ROW_TRAILING} /> : null}
      {entry.actions?.map((item) => (
        <Swift.Button
          key={item.id}
          label={action.started(item) ? 'Started' : item.title}
          swiftStyle={{ ...ACTION_BUTTON, disabled: action.started(item) }}
          onPress={() => action.start(item)}
        />
      ))}
      {target && !entry.actions?.length ? <Swift.Image systemName="chevron.right" swiftStyle={HEADING_CHEVRON} /> : null}
    </Swift.HStack>
  )
  const body = (
    <Swift.VStack alignment="leading" spacing={6} swiftStyle={ROW_PADDING}>
      {line}
      {entry.progress === undefined ? null : <Swift.ProgressView value={entry.progress} total={1} />}
    </Swift.VStack>
  )
  if (!target || entry.actions?.length) return body
  return <Swift.Button swiftStyle={{ buttonStyle: 'plain' }} onPress={() => open(target)}>{body}</Swift.Button>
}

const HEADING_SYMBOL = { font: 'subheadline', fontWeight: 'semibold', foregroundStyle: systemColor.secondaryLabel } as const
const HEADING_CHEVRON = { font: 'footnote', fontWeight: 'semibold', foregroundStyle: systemColor.tertiaryLabel } as const
const COMPACT_SYMBOL = { font: 'footnote', fontWeight: 'semibold', foregroundStyle: systemColor.secondaryLabel } as const
const ROW_TRAILING = { font: 'subheadline', monospacedDigit: true, foregroundStyle: systemColor.secondaryLabel } as const
const ROW_SECONDARY = { font: 'subheadline', foregroundStyle: systemColor.secondaryLabel, lineLimitWithOptionalInt: 1 } as const
const ACTION_BUTTON = { buttonStyle: 'bordered', buttonBorderShape: 'capsule', controlSize: 'small', tint: systemColor.systemBlue } as const
const PROGRESS = { tint: systemColor.systemBlue } as const
const COMPACT_ROW = { gap: 0 } as const
const ROW_PADDING = { paddingTop: 5, paddingBottom: 5 } as const

// the summary sits on the page's ground, its text aligned with InsetListRow's inner padding
const ground = style(column, { gap: 12, paddingInline: 16, paddingBottom: 12 })
const divider = style({ height: 0.5, backgroundColor: systemColor.separator })
const dimmed = style(column, { gap: 12, opacity: 0.4 })
const cardWrap = style(column, { marginBottom: 14 })
const cardBody = style(column, { gap: 12, width: '100%' })
const titled = style(column, { gap: 6 })
const heading = style(row, {
  alignItems: 'center',
  gap: 6,
  height: 32,
  paddingInline: 16,
  borderWidth: 0,
  backgroundColor: 'transparent',
  opacity: { default: 1, active: 0.5 },
})
const headingTitle = style(singleLine, { flex: 1, minWidth: 0, textAlign: 'left', fontSize: 15, lineHeight: '20px', fontWeight: '600', color: systemColor.label })
const titledCard = style(column, {
  padding: '14px 16px',
  borderRadius: 22,
  backgroundColor: systemColor.secondarySystemGroupedBackground,
  overflow: 'hidden',
})
const compactCard = style(column, {
  gap: 6,
  padding: '12px 16px',
  borderWidth: 0,
  borderRadius: 22,
  backgroundColor: systemColor.secondarySystemGroupedBackground,
  overflow: 'hidden',
  textAlign: 'left',
})
const compactButton = style(compactCard, { opacity: { default: 1, active: 0.6 } })
const compactHeading = style(row, { alignItems: 'center', gap: 5 })
const compactTitle = style(singleLine, fill, { fontSize: 13, lineHeight: '18px', fontWeight: '600', color: systemColor.secondaryLabel })
const freshnessRow = style(row, { alignItems: 'center', gap: 6 })
const freshnessText = style(singleLine, fill, { fontSize: 15, lineHeight: '20px' })
const chartBlock = style(column, { gap: 10, width: '100%' })
const legendRow = style(row, { flexWrap: 'wrap', columnGap: 10, rowGap: 4 })
const legendItem = style(row, { alignItems: 'center', gap: 4 })
const dot = style({ width: 9, height: 9, borderRadius: 4.5, flexShrink: 0 })
const legendLabel = style(singleLine, { fontSize: 15, lineHeight: '20px', color: systemColor.secondaryLabel })
const heroRow = style(row, { alignItems: 'baseline', gap: 6 })
const heroValue = style(singleLine, {
  fontSize: 28,
  lineHeight: '33.67px',
  fontWeight: '700',
  fontFamily: 'ui-rounded, -apple-system, sans-serif',
  fontVariantNumeric: 'tabular-nums',
  color: systemColor.label,
})
const heroLabel = style(singleLine, { fontSize: 17, lineHeight: '22px', color: systemColor.secondaryLabel })
const rowsColumn = style(column, { gap: 10, width: '100%' })
const compactRows = style(column, { gap: 4, width: '100%' })
const rowDivider = style({ height: 0.5, marginLeft: 17, backgroundColor: systemColor.separator })
const statusRow = style(column, { gap: 6, width: '100%' })
const statusButton = style(statusRow, { borderWidth: 0, padding: 0, backgroundColor: 'transparent', textAlign: 'left', opacity: { default: 1, active: 0.5 } })
const statusLine = style(row, { alignItems: 'center', gap: 8, width: '100%' })
// continuation lines start under the title, past the dot and its gap
const indented = style(column, { paddingLeft: 17, width: '100%' })
const fillSpace = style(fill)
const rowTitle = style(singleLine, { flexShrink: 0, maxWidth: '55%', fontSize: 17, lineHeight: '22px', color: systemColor.label })
// small holds three two-line rows in its fixed height
const compactTitleText = style(singleLine, fill, { fontSize: 16, lineHeight: '20px', fontWeight: '600', color: systemColor.label })
const compactSubtitle = style(singleLine, { fontSize: 14, lineHeight: '18px', color: systemColor.secondaryLabel })
const rowSubtitleInline = style(singleLine, fill, { fontSize: 17, lineHeight: '22px', color: systemColor.secondaryLabel })
const rowSubtitle = style(singleLine, { fontSize: 15, lineHeight: '20px', color: systemColor.secondaryLabel })
const rowTrailing = style(singleLine, {
  flexShrink: 0,
  fontSize: 15,
  lineHeight: '20px',
  fontVariantNumeric: 'tabular-nums',
  color: systemColor.secondaryLabel,
})
const bone = style({ borderRadius: 6, backgroundColor: systemColor.tertiarySystemFill })
const skeletonChart = style(column, { gap: 8, width: '100%' })
const skeletonStat = style(column, fill, { gap: 6 })
