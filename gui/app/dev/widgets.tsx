import { style, systemColor, useGlobalSearchParams, useSafeAreaInsets } from 'one'
import { useState } from 'react'
import { nowMs } from '~/features/tm/now'
import type { PluginValueRow } from '~/features/tm/zeroSchema'
import { publishedValues, widgetFreshness } from '~/features/widgets/widgetDisplay'
import type { WidgetDefinition, WidgetSize } from '~/features/widgets/widgetModel'
import releases from '~/features/widgets/releasesFixture.json'
import { column, row } from '~/interface/layout'
import { clockTime, hourLabel } from '~/interface/tm/textUtils'
import { WidgetBody } from '~/interface/tm/widgets/PlacedWidget'
import type { WidgetValues } from '~/interface/tm/widgets/widgetData'

// a hidden design board for widgets, captured by `scripts/capture.ts widgets`:
// the Releases widget from a live collector run, its timestamps moved so every
// age reads as it did when collected, at each size and in each freshness state.
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const definition = releases.definition as unknown as WidgetDefinition

// every timestamp in the snapshot, moved by `delta`
function shifted<T>(value: T, delta: number): T {
  if (Array.isArray(value)) return value.map((entry) => shifted(entry, delta)) as T
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [
    key,
    typeof entry === 'number' && key.endsWith('_ms') && key !== 'bin_ms' ? entry + delta : shifted(entry, delta),
  ])) as T
}

type Case = { id: string; caption: string; size: WidgetSize; published?: number; run?: number; error?: string; failed?: string; asleep?: boolean; offline?: boolean }

const SIZES: Case[] = (['tiny', 'small', 'medium', 'large'] as const).map((size) => ({
  id: `widget-${size}`,
  caption: size[0]!.toUpperCase() + size.slice(1),
  size,
  published: 2 * MINUTE,
  run: 2 * MINUTE,
}))
const STATES: Case[] = [
  { id: 'state-fresh', caption: 'Fresh', size: 'medium', published: 2 * MINUTE, run: 2 * MINUTE },
  { id: 'state-partial', caption: 'Partial: one source failed, others current', size: 'medium', published: 2 * MINUTE, run: 2 * MINUTE, failed: 'github' },
  { id: 'state-stale', caption: 'Stale: its machine is asleep, past the 15m target', size: 'medium', published: 19 * HOUR, run: 19 * HOUR, asleep: true },
  { id: 'state-down', caption: 'Collector down: its machine is up, no run in twice its cadence', size: 'medium', published: 3 * HOUR, run: 3 * HOUR },
  { id: 'state-failing', caption: 'Failing: the last run errored', size: 'medium', published: 9 * MINUTE, run: 4 * MINUTE, error: 'gh auth expired' },
  { id: 'state-offline', caption: 'Offline: this device cannot reach Zero', size: 'medium', published: 2 * MINUTE, run: 2 * MINUTE, offline: true },
  { id: 'state-waiting', caption: 'Waiting: nothing published yet', size: 'medium' },
]

function boardValues(entry: Case, options: Record<string, string>, now: number): WidgetValues {
  const age = entry.published ?? 0
  const delta = now - age - releases.collected_at_ms
  const values = shifted(releases.values, delta) as unknown as PluginValueRow['values']
  const row: PluginValueRow | undefined = entry.published === undefined ? undefined : {
    id: 'contrast:releases',
    plugin: 'releases',
    scope: 'contrast',
    machine_id: 'studio-64',
    values,
    sources: releases.sources.map((source) => ({
      ...source,
      checked_at_ms: now - entry.run!,
      ...(source.id === entry.failed ? { ok: false, error: 'HTTP 503' } : {}),
    })),
    published_at_ms: now - age,
    run_at_ms: now - entry.run!,
    error: entry.error ?? null,
  }
  const freshness = widgetFreshness({
    row,
    definition,
    connected: !entry.offline,
    now,
    machine: { label: 'studio-64', online: !entry.asleep },
    clock: clockTime,
  })
  const own = row?.values ?? shifted(releases.values, now - releases.collected_at_ms) as unknown as PluginValueRow['values']
  return {
    values: publishedValues(own, definition, options, now, { hour: hourLabel }),
    freshness,
    redacted: !row,
    publisher: row?.machine_id,
  }
}

export default function WidgetsDesignRoute() {
  // `?cases=widget-large,state-stale` shows only those, for a full-screen native capture
  const { cases } = useGlobalSearchParams<{ cases?: string }>()
  return <WidgetsBoard cases={cases} />
}

// the Mac host has no route links, so a capture build renders this directly
export function WidgetsBoard({ cases }: { cases?: string }) {
  const now = nowMs()
  const shown = cases?.split(',')
  const visible = (entry: Case) => !shown || shown.includes(entry.id)
  const insets = useSafeAreaInsets()
  const [options, setOptions] = useState<Record<string, string>>({})
  const setOption = (name: string, value: string) => setOptions((current) => ({ ...current, [name]: value }))
  const draw = (entry: Case) => (
    <div key={entry.id} {...cell} data-testid={entry.id}>
      <div {...caption}>{entry.caption}</div>
      <WidgetBody definition={definition} size={entry.size} values={boardValues(entry, options, now)} frame="titled" active setOption={setOption} />
    </div>
  )
  return (
    <div {...scroll}>
      <div {...board} style={{ paddingTop: insets.top + 16 }}>
        {SIZES.slice(0, 2).filter(visible).map((entry) => (
          <div key={entry.id} {...pair}>
            <div {...half}>{draw(entry)}</div>
            <div {...half} />
          </div>
        ))}
        {SIZES.slice(2).filter(visible).map(draw)}
        {STATES.filter(visible).map(draw)}
      </div>
    </div>
  )
}

const scroll = style(column, { flex: 1, overflowY: 'auto', backgroundColor: systemColor.systemGroupedBackground })
const board = style(column, { gap: 28, padding: '24px 16px 48px', width: '100%', maxWidth: 960, alignSelf: 'center' })
const pair = style(row, { gap: 12, alignItems: 'stretch' })
const half = style(column, { flex: 1, minWidth: 0 })
const cell = style(column, { gap: 8, flexGrow: 1 })
const caption = style({ fontSize: 13, lineHeight: '18px', color: systemColor.secondaryLabel, paddingInline: 4 })
