import { style, systemColor, useRouter, type Href, type SFSymbolName } from 'one'
import { iOS } from 'one/ios'
import { Children, Fragment, useState, type ReactNode } from 'react'
import type { WidgetChartData, WidgetMetricData, WidgetRowData, WidgetTone } from '~/features/widgets/widgetModel'
import { useSession } from '~/features/session/useSession'
import { column, fill, row, singleLine } from '~/interface/layout'
import { InsetListRow } from '../mobile/next/InsetListRow.native'
import { OverviewChart, OverviewStat, OverviewStats, STACK_COLORS } from '../mobile/next/OverviewStats.native'
import { useWidgetInstance } from '../widgets/widgetData'

const Swift = iOS

const TONE_TINT = { accent: 'systemBlue', positive: 'systemGreen', warning: 'systemOrange', danger: 'systemRed' } as const satisfies Record<WidgetTone, keyof typeof systemColor>

export function Widget({ title, symbol, to, children }: { size?: string; title?: string; symbol?: string; to?: string; children?: ReactNode }) {
  const frame = useWidgetInstance()?.frame ?? 'titled'
  const router = useRouter()
  const parts = Children.toArray(children).filter((child) => typeof child !== 'string')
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
  const body = <div {...cardBody}>{parts}</div>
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
        <button type="button" {...heading} aria-label={to ? `Open ${title}` : title} onClick={to ? () => router.navigate(to as Href) : undefined}>
          {symbol ? <Swift.Image systemName={symbol as SFSymbolName} swiftStyle={HEADING_SYMBOL} /> : null}
          <div {...headingTitle}>{title}</div>
          {to ? <Swift.Image systemName="chevron.right" swiftStyle={HEADING_CHEVRON} /> : null}
        </button>
      ) : null}
      <div {...titledCard}>{body}</div>
    </div>
  )
}

export function WidgetChart({ value }: { value: WidgetChartData }) {
  const instance = useWidgetInstance()
  const range = value.range
  return (
    <OverviewChart
      caption={value.caption}
      count={value.count}
      unit={value.unit}
      bins={value.bins}
      stacks={value.stacks}
      axis={value.axis}
      range={range && instance ? { options: range.options, selection: range.selection, onSelect: (next) => instance.setOption(range.option, next) } : undefined}
    />
  )
}

export function WidgetStats({ metrics }: { metrics: readonly WidgetMetricData[] }) {
  return (
    <OverviewStats>
      {metrics.map((metric) => (
        <OverviewStat key={metric.label} value={metric.value} label={metric.label} tint={metric.tone ? TONE_TINT[metric.tone] : undefined} />
      ))}
    </OverviewStats>
  )
}

export function WidgetRows({ rows, title, collapsed }: { rows: readonly WidgetRowData[]; title?: string; collapsed?: boolean }) {
  const active = useWidgetInstance()?.active ?? true
  const [expanded, setExpanded] = useState(!collapsed)
  if (!rows.length) return null
  if (title) {
    return (
      <Swift.DisclosureGroup label={title} isExpanded={expanded} onIsExpandedChange={setExpanded}>
        {rows.map((entry) => <ProgressRow key={entry.id} entry={entry} active={active && expanded} />)}
      </Swift.DisclosureGroup>
    )
  }
  return (
    <div {...legend}>
      {rows.map((entry) => (
        <div key={entry.id} {...legendRow}>
          {entry.color === undefined ? null : (
            <div {...legendDot} style={{ backgroundColor: systemColor[STACK_COLORS[entry.color % STACK_COLORS.length].system] }} />
          )}
          <div {...legendName}>{entry.title}</div>
          {entry.trailing ? <div {...legendCount}>{entry.trailing}</div> : null}
        </div>
      ))}
    </div>
  )
}

function ProgressRow({ entry, active }: { entry: WidgetRowData; active: boolean }) {
  const session = useSession(active && entry.session ? entry.session : undefined).session
  return (
    <Swift.VStack alignment="leading" spacing={6}>
      <Swift.HStack>
        <Swift.Text text={session?.slug ?? entry.title} swiftStyle={{ lineLimitWithOptionalInt: 1 }} />
        <Swift.Spacer />
        {entry.trailing ? <Swift.Text text={entry.trailing} swiftStyle={ROW_TRAILING} /> : null}
      </Swift.HStack>
      {entry.progress === undefined ? null : <Swift.ProgressView value={entry.progress} total={1} />}
    </Swift.VStack>
  )
}

const HEADING_SYMBOL = { font: 'subheadline', fontWeight: 'semibold', foregroundStyle: systemColor.secondaryLabel } as const
const HEADING_CHEVRON = { font: 'footnote', fontWeight: 'semibold', foregroundStyle: systemColor.tertiaryLabel } as const
const ROW_TRAILING = { font: 'subheadline', monospacedDigit: true, foregroundStyle: systemColor.secondaryLabel } as const

// the summary sits on the page's ground, its text aligned with InsetListRow's inner padding
const ground = style(column, { gap: 12, paddingInline: 16, paddingBottom: 12 })
const divider = style({ height: 0.5, backgroundColor: systemColor.separator })
const cardWrap = style(column, { marginBottom: 14 })
const cardBody = style(column, { gap: 10, width: '100%' })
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
const legend = style(column, { gap: 6, width: '100%' })
const legendRow = style(row, { alignItems: 'center', gap: 8, width: '100%' })
const legendDot = style({ width: 9, height: 9, borderRadius: 4.5, flexShrink: 0 })
const legendName = style(singleLine, fill, { fontSize: 17, lineHeight: '20.33px', color: systemColor.label })
const legendCount = style(singleLine, {
  flexShrink: 0,
  fontSize: 15,
  lineHeight: '18px',
  fontVariantNumeric: 'tabular-nums',
  color: systemColor.secondaryLabel,
})
