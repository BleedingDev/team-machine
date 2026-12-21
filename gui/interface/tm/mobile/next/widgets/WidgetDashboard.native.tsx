import { style, systemColor, useSafeAreaInsets } from 'one'
import { memo, useMemo, useState } from 'react'
import { column } from '~/interface/layout'
import { WidgetEditor } from '../../../widgets/WidgetEditor'
import { WidgetSurfaceView } from '../../../widgets/WidgetSurfaceView'
import { NO_WIDGETS, useSurfaceWidgets } from '../../../widgets/widgetLayout'
import { DOCK_SHEET_MIN_HEIGHT } from '../DockSheet.native'
import { TabStack, type TabHeaderRightItems } from '../TabStack.native'

// the Dashboard: the owner's widgets, each titled and opening its page. Edit
// adds and removes them; a long press on one sizes or removes it.
export const WidgetDashboard = memo(function WidgetDashboard({ active, title }: { active: boolean; title?: string }) {
  const insets = useSafeAreaInsets()
  const empty = useSurfaceWidgets('dashboard').length === 0
  const [editing, setEditing] = useState(false)
  const editItems = useMemo<TabHeaderRightItems>(() => ({ tintColor }) => [{
    type: 'button',
    identifier: 'dashboard-edit',
    label: 'Edit',
    'aria-label': 'Edit Widgets',
    icon: { type: 'sfSymbol', name: 'square.grid.2x2' },
    tintColor,
    onClick: () => setEditing(true),
  }], [])
  const page = (
    <div {...scroll} data-testid={active ? 'widget-dashboard' : undefined}>
      <div {...pageRoot} style={{ paddingTop: (title ? insets.top : 0) + 8, paddingBottom: insets.bottom + DOCK_SHEET_MIN_HEIGHT + 24 }}>
        {title ? null : (
          // a raised sheet has no header, so Edit sits at the top of the page
          <button type="button" {...editButton} aria-label="Edit Widgets" onClick={() => setEditing(true)}>Edit</button>
        )}
        {empty ? <div {...emptyText}>{NO_WIDGETS}</div> : null}
        <WidgetSurfaceView surface="dashboard" frame="titled" active={active} />
      </div>
      <WidgetEditor surface="dashboard" open={editing} onClose={() => setEditing(false)} />
    </div>
  )
  return title ? <TabStack title={title} headerRightItems={editItems}>{page}</TabStack> : page
})

const scroll = style(column, { flex: 1, overflowY: 'auto' })
const pageRoot = style(column, { gap: 18, paddingInline: 16 })
const emptyText = style({ paddingInline: 4, paddingTop: 24, fontSize: 17, lineHeight: '22px', color: systemColor.secondaryLabel })
const editButton = style({
  alignSelf: 'flex-end',
  paddingInline: 4,
  borderWidth: 0,
  backgroundColor: 'transparent',
  fontSize: 17,
  lineHeight: '22px',
  color: systemColor.systemBlue,
  opacity: { default: 1, active: 0.5 },
})
