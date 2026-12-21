import { iOS } from 'one/ios'
import { WIDGET_SURFACES } from '~/features/widgets/widgetModel'
import { useEffect, useState } from 'react'
import { WIDGET_SIZES, type WidgetSurface } from '~/features/widgets/widgetModel'
import { NativeChoice, NativeForm, NativeSection } from '~/ui/NativeChoice.ios'
import { RowButton } from '../mobile/next/RowButton.native'
import { NativeFormSheet } from '../NativeFormSheet.ios'
import { SIZE_LABEL, SURFACE_TITLE, useWidgetEditor, widgetActions } from './widgetLayout'

const Swift = iOS

const SURFACE_OPTIONS = WIDGET_SURFACES.map((value) => ({ value, label: SURFACE_TITLE[value] }))

// the widgets on each surface, and the ones that can be added to it. it opens
// on the surface it was asked from.
export function WidgetEditor({ surface, open, onClose }: { surface: WidgetSurface; open: boolean; onClose: () => void }) {
  const [shown, setShown] = useState(surface)
  useEffect(() => {
    if (open) setShown(surface)
  }, [open, surface])
  const { placed, addable } = useWidgetEditor(shown, open)
  return (
    <NativeFormSheet open={open} onOpenChange={(next) => { if (!next) onClose() }} title="Widgets" dismiss="done">
      <NativeForm>
        <NativeSection>
          <NativeChoice label="Page" options={SURFACE_OPTIONS} selection={shown} segmented onSelect={(value) => setShown(value as WidgetSurface)} />
        </NativeSection>
        {placed.length ? (
          <NativeSection title={`On ${SURFACE_TITLE[shown]}`}>
            {placed.map(({ placement, definition }) => (
              <Swift.Button
                key={placement.id}
                label={`Remove ${definition.title}`}
                systemImage="minus.circle"
                buttonRole="destructive"
                onPress={() => widgetActions.remove(shown, placement.id)}
              />
            ))}
          </NativeSection>
        ) : null}
        <NativeSection title="Add">
          {addable.map(({ id, definition, size }) => (
            <RowButton
              key={id}
              label={definition.title}
              subtitle={WIDGET_SIZES.filter((entry) => definition.sources[entry]).map((entry) => SIZE_LABEL[entry]).join(', ')}
              symbol="plus.circle"
              symbolColor="green"
              chevron={false}
              onPress={() => widgetActions.add(shown, id, size)}
            />
          ))}
        </NativeSection>
      </NativeForm>
    </NativeFormSheet>
  )
}
