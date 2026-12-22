import { style, useIsFocused } from 'one'
import { useContext, type ReactNode } from 'react'
import { Plus } from '~/interface/icons/lucide'
import { column, fill, row } from '~/interface/layout'
import { Glass } from '~/ui/Glass'
import { useLaunchSheet } from '../DesktopLaunchSheet'
import { usePipBottomAvoidance } from '../FloatingPip'
import { useMiniToastBottomOffset } from './MiniToast'
import { ShellBottomInset } from './next/shellListMargin'

const scene = style(column, fill, { position: 'relative' })
const DOCK_HEIGHT = 48
const DOCK_GAP = 8
export const CHAT_DOCK_CLEARANCE = DOCK_HEIGHT + DOCK_GAP
const dock = style({ position: 'absolute', right: 16, left: 16 })
const action = style(row, {
  height: DOCK_HEIGHT,
  alignItems: 'center',
  gap: 10,
  paddingInline: 16,
  borderWidth: 0,
  backgroundColor: 'transparent',
  color: 'var(--color12)',
  fontFamily: 'var(--f-family)',
  fontSize: 15,
  fontWeight: '500',
  pointerEvents: 'auto',
})

export function ChatDock({ bottom }: { bottom: number }) {
  const openLaunchSheet = useLaunchSheet()
  return (
    <div {...dock} style={{ bottom: bottom + DOCK_GAP }}>
      <Glass radius={DOCK_HEIGHT / 2}>
        <button {...action} type="button" data-testid="new-chat" onClick={() => openLaunchSheet?.({ mode: 'new' })}>
          <Plus size={21} color="var(--color12)" />
          New chat
        </button>
      </Glass>
    </div>
  )
}

export function TabScene({ children, accessoryHeight = 0 }: { children: ReactNode; accessoryHeight?: number }) {
  const focused = useIsFocused()
  const bottom = useContext(ShellBottomInset) + accessoryHeight
  usePipBottomAvoidance(bottom, focused, { includeSafeArea: false })
  useMiniToastBottomOffset(bottom, focused)
  return (
    <div {...scene} style={{ '--tab-bar-clearance': `${bottom}px` }}>
      <ShellBottomInset.Provider value={bottom}>{children}</ShellBottomInset.Provider>
    </div>
  )
}
