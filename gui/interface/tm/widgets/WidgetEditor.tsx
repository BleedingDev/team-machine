import type { WidgetSurface } from '~/features/widgets/widgetModel'
import { Dialog } from '~/ui/Dialog'
import { WidgetEditorList } from './WidgetEditorList'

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
