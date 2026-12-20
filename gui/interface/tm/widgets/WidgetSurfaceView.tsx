import { style } from 'one'
import * as UI from 'one/ui'
import { useState } from 'react'
import { WIDGET_SIZES, type WidgetDefinition, type WidgetPlacement, type WidgetSurface } from '~/features/widgets/widgetModel'
import { column } from '~/interface/layout'
import { renderMenuActions, type MenuAction } from '../menuActions'
import { PlacedWidget } from './PlacedWidget'
import type { WidgetFrame } from './widgetData'
import { WidgetEditor } from './WidgetEditor'
import { SIZE_LABEL, useSurfaceWidgets, widgetActions } from './widgetLayout'

// a surface's placed widgets. a long press or right click edits, resizes or removes one.
export function WidgetSurfaceView({ surface, frame, active, openSession }: {
  surface: WidgetSurface
  frame: WidgetFrame
  active: boolean
  openSession?: (id: string) => void
}) {
  const placements = useSurfaceWidgets(surface)
  const [editing, setEditing] = useState(false)
  return (
    <>
      {placements.map(({ placement, definition }) => (
        <UI.ContextMenu.Root key={JSON.stringify([placement.id, definition.data])}>
          <UI.ContextMenu.Trigger {...trigger} data-testid={`widget:${placement.id}`}>
            <PlacedWidget definition={definition} surface={surface} placement={placement} frame={frame} active={active} openSession={openSession} />
          </UI.ContextMenu.Trigger>
          <UI.ContextMenu.Popup className="tm-menu">
            {renderMenuActions(placementMenu(surface, placement, definition, () => setEditing(true)))}
          </UI.ContextMenu.Popup>
        </UI.ContextMenu.Root>
      ))}
      <WidgetEditor surface={surface} open={editing} onClose={() => setEditing(false)} />
    </>
  )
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

const trigger = style(column, { alignSelf: 'stretch' })
