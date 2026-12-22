import { style } from 'one'
import * as UI from 'one/ui'
import { useState } from 'react'
import { WIDGET_SIZES, type WidgetDefinition, type WidgetPlacement, type WidgetSize, type WidgetSurface } from '~/features/widgets/widgetModel'
import { column, row } from '~/interface/layout'
import { renderMenuActions, type MenuAction } from '../menuActions'
import { PlacedWidget } from './PlacedWidget'
import type { WidgetFrame } from './widgetData'
import { WidgetEditor } from './WidgetEditor'
import { SIZE_LABEL, useSurfaceWidgets, widgetActions } from './widgetLayout'

type Placed = { placement: WidgetPlacement; definition: WidgetDefinition }

// a surface's placed widgets. two tiny or two small widgets in a row share it;
// with more than one lane (a wide window) each widget goes to the shortest lane,
// and `stacked` gives each its own row where half the width is too narrow for it. a long press or right click edits, resizes or removes one.
export function WidgetSurfaceView({ surface, frame, active, openSession, lanes = 1, stacked = false, gap = 18 }: {
  surface: WidgetSurface
  frame: WidgetFrame
  active: boolean
  openSession?: (id: string) => void
  lanes?: number
  stacked?: boolean
  gap?: number
}) {
  const placements = useSurfaceWidgets(surface)
  const [editing, setEditing] = useState(false)
  const item = ({ placement, definition }: Placed) => (
    <UI.ContextMenu.Root key={JSON.stringify([placement.id, definition.data])}>
      <UI.ContextMenu.Trigger {...trigger} data-testid={`widget:${placement.id}`}>
        <PlacedWidget definition={definition} surface={surface} placement={placement} frame={frame} active={active} openSession={openSession} />
      </UI.ContextMenu.Trigger>
      <UI.ContextMenu.Popup className="tm-menu">
        {renderMenuActions(placementMenu(surface, placement, definition, () => setEditing(true)))}
      </UI.ContextMenu.Popup>
    </UI.ContextMenu.Root>
  )
  const single = stacked || lanes > 1
  const grouped = single ? placements.map((entry) => [entry]) : widgetRows(placements)
  // a lone tiny or small widget keeps its half width
  const rows = grouped.map((entry) =>
    single || entry.length === 1 && !COMPACT.includes(entry[0]!.placement.size) ? item(entry[0]!) : (
      <div key={entry.map((part) => part.placement.id).join()} {...pair} style={{ gap: gap * 0.66 }}>
        {entry.map((part) => <div key={part.placement.id} {...pairCell}>{item(part)}</div>)}
        {entry.length === 1 ? <div {...pairCell} /> : null}
      </div>
    ))
  const editor = <WidgetEditor surface={surface} open={editing} onClose={() => setEditing(false)} />
  if (lanes <= 1) return <>{rows}{editor}</>
  return (
    <>
      <div {...laneRow} style={{ gap }}>
        {packLanes(grouped, lanes).map((lane, index) => (
          <div key={index} {...laneColumn} style={{ gap }}>{lane.map((at) => rows[at])}</div>
        ))}
      </div>
      {editor}
    </>
  )
}

const COMPACT: readonly WidgetSize[] = ['tiny', 'small']

// consecutive tiny or small widgets of one size pair up into a row
function widgetRows(placements: readonly Placed[]): Placed[][] {
  const rows: Placed[][] = []
  for (const entry of placements) {
    const last = rows.at(-1)
    const size = entry.placement.size
    if (last?.length === 1 && COMPACT.includes(size) && last[0]!.placement.size === size) last.push(entry)
    else rows.push([entry])
  }
  return rows
}

// rough heights, enough to balance lanes without measuring them
const WEIGHT: Record<WidgetSize, number> = { tiny: 1, small: 2, medium: 4, large: 8 }

function packLanes(rows: readonly Placed[][], lanes: number): number[][] {
  const packed = Array.from({ length: lanes }, () => ({ weight: 0, rows: [] as number[] }))
  rows.forEach((entry, index) => {
    const lane = packed.reduce((best, next) => (next.weight < best.weight ? next : best))
    lane.rows.push(index)
    lane.weight += WEIGHT[entry[0]!.placement.size]
  })
  return packed.map((lane) => lane.rows)
}

function placementMenu(surface: WidgetSurface, placement: WidgetPlacement, definition: WidgetDefinition, edit: () => void): MenuAction[] {
  const sizes = WIDGET_SIZES.filter((size) => definition.sources[size])
  return [
    { id: 'edit', title: 'Edit Widgets', icon: 'square.grid.2x2', onSelect: edit },
    ...(sizes.length > 1
      ? [{
          kind: 'section' as const,
          id: 'size',
          items: sizes.map((size) => ({
            id: size,
            title: SIZE_LABEL[size],
            checked: size === placement.size,
            onSelect: () => widgetActions.resize(surface, placement.id, size),
          })),
        }]
      : []),
    { id: 'remove', title: 'Remove Widget', icon: 'minus.circle', destructive: true, onSelect: () => widgetActions.remove(surface, placement.id) },
  ]
}

const trigger = style(column, { alignSelf: 'stretch', flexGrow: 1 })
const pairCell = style(column, { flex: 1, minWidth: 0 })
const pair = style(row, { alignItems: 'stretch' })
const laneRow = style(row, { alignItems: 'flex-start', width: '100%' })
const laneColumn = style(column, { flex: 1, minWidth: 0 })
