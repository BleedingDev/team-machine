import type { ReactNode } from 'react'
import { DialogBody, DialogSurface } from '~/ui/Dialog'

export type SheetProps = {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onClosed?: () => void
  children: ReactNode
  // the system sheet's options (Sheet.native.tsx)
  showHandle?: boolean
  showsVerticalScrollIndicator?: boolean
  contentPadding?: boolean
}

// web and Mac present a sheet as the shared dialog: a centered card on a wide
// window, a bottom sheet only below One's compact width. the content draws its
// own header and close.
export function Sheet({ open, onOpenChange, onClosed, children }: SheetProps) {
  return (
    <DialogSurface open={!!open} onOpenChange={(next) => onOpenChange?.(next)} onOpenChangeComplete={(next) => { if (!next) onClosed?.() }} closeLabel={false}>
      <DialogBody>{children}</DialogBody>
    </DialogSurface>
  )
}
