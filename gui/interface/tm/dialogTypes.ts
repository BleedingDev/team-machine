import type { ReactNode } from 'react'

export type DialogAction = {
  label: string
  onPress: () => void
  disabled?: boolean
  destructive?: boolean
}

export type DialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  // after the close animation, when the dialog can unmount
  onClosed?: () => void
  title: string
  subtitle?: ReactNode
  icon?: ReactNode
  children?: ReactNode
  // the footer: one primary action on the trailing edge, a secondary (usually
  // Cancel) before it, and an optional action on the leading edge
  primary?: DialogAction
  secondary?: DialogAction
  leading?: DialogAction
  // false: Escape and a backdrop press shake the dialog instead of closing it
  dismissable?: boolean
  closeLabel?: string
  // a small card takes its width and fits its content; a large one holds a
  // whole screen at a fixed frame. a sheet always spans the window
  size?: 'small' | 'large'
  width?: number
  role?: 'dialog' | 'alertdialog'
  // iOS only (Dialog.ios.tsx): present as a SwiftUI sheet whose navigation bar
  // carries the title, cancel and the primary action
  nativeSheet?: {
    // a menu on the title (SwiftUI toolbarTitleMenu), shown with the system chevron.
    titleMenu?: {
      options: { value: string; label: string }[]
      selection?: string
      onSelect: (value: string) => void
    }
  }
}
