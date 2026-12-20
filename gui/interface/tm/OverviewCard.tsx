import type { ReactNode } from 'react'
import { style } from 'one'
import { IS_MOBILE } from '~/features/tm/platform'
import { column, fill, row, singleLine, textSize } from '~/interface/layout'

const statValue = style(textSize[5], { fontWeight: '600', fontVariant: 'tabular-nums' })

const card = style(column, {
  borderRadius: 'var(--c-radius-4)',
  backgroundColor: 'light-dark(rgba(0, 0, 0, 0.035), rgba(255, 255, 255, 0.055))',
  padding: 'var(--c-space-3) var(--c-space-4)',
  gap: 'var(--c-space-3)',
})

const stretchedCard = style(card, { flexGrow: 1 })

const statCopy = style(column, fill, { minWidth: 0 })

const stats = style(row, { gap: 'var(--c-space-3)' })

const statLabel = style(textSize[1], { color: 'var(--color10)' })
const mobileStatLabel = style(statLabel, singleLine)
const statDetail = style(textSize[1], singleLine, { color: 'var(--color9)' })

// web and macOS: a tab's overview card, the twin of the native one
// (mobile/next/OverviewStats.native.tsx), holding a widget's chart, stats and rows.
// `stretch` fills a row it shares, so two side by side keep one height
export function OverviewCard({ children, stretch }: { children: ReactNode; stretch?: boolean }) {
  return (
    <div {...(stretch ? stretchedCard : card)}>
      {children}
    </div>
  )
}

export function OverviewStats({ children }: { children: ReactNode }) {
  return <div {...stats}>{children}</div>
}

const TONE = { blue: 'blue10', orange: 'orange10', red: 'red10' } as const

// a figure, its label, and what it is measured against ("2h target")
export function OverviewStat({ value, label, detail, tone }: { value: string; label: string; detail?: string; tone?: keyof typeof TONE }) {
  return (
    <div {...statCopy}>
      <span {...statValue} style={{ color: `var(--${tone ? TONE[tone] : 'color12'})` }}>
        {value}
      </span>
      <span {...(IS_MOBILE ? mobileStatLabel : statLabel)}>
        {label}
      </span>
      {detail ? <span {...statDetail}>{detail}</span> : null}
    </div>
  )
}
