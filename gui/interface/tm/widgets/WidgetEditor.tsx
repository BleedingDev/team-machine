import { style } from 'one'
import * as UI from 'one/ui'
import { useState } from 'react'
import { WIDGET_SIZES, type WidgetSurface } from '~/features/widgets/widgetModel'
import { Plus, Trash2 } from '~/interface/icons/lucide'
import { column, row, singleLine, textSize } from '~/interface/layout'
import { Dialog } from '~/ui/Dialog'
import { Segmented } from '../shellParts'
import { SIZE_LABEL, SURFACE_TITLE, useWidgetEditor, WIDGET_SURFACES, widgetActions } from './widgetLayout'

const SURFACE_OPTIONS = WIDGET_SURFACES.map((value) => ({ value, label: SURFACE_TITLE[value] }))

// web and macOS: the widgets on each surface, and the ones that can be added.
// the twin of WidgetEditor.ios.tsx
export function WidgetEditor({ surface, open, onClose }: { surface: WidgetSurface; open: boolean; onClose: () => void }) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => { if (!next) onClose() }}
      title="Widgets"
      width={420}
      primary={{ label: 'Done', onPress: onClose }}
    >
      {open ? <WidgetEditorList surface={surface} /> : null}
    </Dialog>
  )
}

// the editor's lists, also the Dashboard's sidebar on a wide window. it opens
// on the surface it was asked from.
export function WidgetEditorList({ surface }: { surface: WidgetSurface }) {
  const [shown, setShown] = useState(surface)
  const { placed, addable } = useWidgetEditor(shown)
  return (
    <div {...body}>
      <Segmented accessibilityLabel="Page" options={SURFACE_OPTIONS} value={shown} onChange={(value) => setShown(value as WidgetSurface)} stretch />
      {placed.map(({ placement, definition }) => (
        <div key={placement.id} {...editorRow}>
          <div {...rowText}>
            <span {...rowTitle}>{definition.title}</span>
            <span {...rowDetail}>{SIZE_LABEL[placement.size]}</span>
          </div>
          <UI.Button {...rowButton} aria-label={`Remove ${definition.title}`} onClick={() => widgetActions.remove(shown, placement.id)}>
            <Trash2 size={14} color="red10" />
          </UI.Button>
        </div>
      ))}
      <span {...groupTitle}>Add</span>
      {addable.map(({ definition, size }) => (
        <div key={definition.id} {...editorRow}>
          <div {...rowText}>
            <span {...rowTitle}>{definition.title}</span>
            <span {...rowDetail}>{WIDGET_SIZES.filter((entry) => definition.sources[entry]).map((entry) => SIZE_LABEL[entry]).join(', ')}</span>
          </div>
          <UI.Button {...rowButton} aria-label={`Add ${definition.title}`} onClick={() => widgetActions.add(shown, definition.id, size)}>
            <Plus size={14} color="green10" />
          </UI.Button>
        </div>
      ))}
    </div>
  )
}

const body = style(column, { gap: 'var(--c-space-2)' })
const groupTitle = style(textSize[1], { fontWeight: '600', color: 'var(--color10)', paddingTop: 'var(--c-space-2)' })
const editorRow = style(row, { alignItems: 'center', gap: 'var(--c-space-2)', minHeight: 36 })
const rowText = style(column, { flex: 1, minWidth: 0 })
const rowTitle = style(textSize[3], singleLine)
const rowDetail = style(textSize[1], singleLine, { color: 'var(--color10)' })
const rowButton = style(row, {
  alignItems: 'center',
  justifyContent: 'center',
  width: 28,
  height: 28,
  borderRadius: 14,
  backgroundColor: { default: 'var(--color3)', hover: 'var(--color4)' },
})
