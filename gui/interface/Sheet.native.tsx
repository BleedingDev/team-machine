import { One, style } from 'one'
import * as UI from 'one/ui'
import { useEffect, useState } from 'react'
import { column } from '~/interface/layout'
import { useSideInsets } from '~/interface/platform/SideSafeArea'
import type { SheetProps } from './Sheet'

// the app's bottom sheet on One UI's sheet: the system presents it with its
// detents, grabber and swipe to dismiss above every bar. web and Mac present
// the shared dialog instead (Sheet.tsx).

const SNAP_POINTS = [0.5, 1]

const sheetContent = style(column)

const paddedSheetContent = style(column, {
  paddingInline: 20,
  paddingTop: 24,
  gap: 12,
})

export function Sheet({
  open,
  onOpenChange,
  onClosed,
  children,
  showHandle = true,
  showsVerticalScrollIndicator = true,
  contentPadding = true,
}: SheetProps) {
  // native sheets start with a zero-size frame until SwiftUI presents them, so
  // keeping a closed sheet unmounted avoids painting its content at (0, 0).
  const sides = useSideInsets()
  const [mounted, setMounted] = useState(Boolean(open))
  if (open && !mounted) setMounted(true)

  useEffect(() => {
    if (open) return
    if (!mounted) return onClosed?.()
    const timer = setTimeout(() => setMounted(false), 600)
    return () => clearTimeout(timer)
  }, [mounted, onClosed, open])

  if (!mounted) return null

  return (
    <UI.Sheet.Root
      open={!!open}
      onOpenChange={(next: boolean) => onOpenChange?.(next)}
      onOpenChangeComplete={(next: boolean) => { if (!next) setMounted(false) }}
      snapPoints={One.platform !== 'android' ? SNAP_POINTS : undefined}
    >
      <UI.Sheet.Viewport
        nativeSheet={{
          presentationDragIndicator: showHandle ? 'visible' : 'hidden',
          presentationContentInteraction: 'scrolls',
        }}
      >
        <UI.Sheet.Backdrop />
        <UI.Sheet.Popup
          scrollbarWidth={showsVerticalScrollIndicator ? undefined : 'none'}
        >
          <div
            {...(contentPadding ? paddedSheetContent : sheetContent)}
            // a system sheet spans the window, so the duo's status column covers its side
            style={{
              paddingLeft: (contentPadding ? 20 : 0) + sides.left,
              paddingRight: (contentPadding ? 20 : 0) + sides.right,
            }}
          >
            {children}
          </div>
        </UI.Sheet.Popup>
      </UI.Sheet.Viewport>
    </UI.Sheet.Root>
  )
}
