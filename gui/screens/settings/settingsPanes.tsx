import { style, useRouter } from 'one'
import { createContext, useContext, useSyncExternalStore } from 'react'
import { IS_MACOS } from '~/features/tm/platform'
import { column } from '~/interface/layout'
import type { SettingsPaneId, SettingsPaneProps } from './SettingsPresentationTypes'

let activePane: SettingsPaneId = 'connection'
const listeners = new Set<() => void>()

export function setActiveSettingsPane(next: SettingsPaneId) {
  if (activePane === next) return
  activePane = next
  for (const listener of listeners) listener()
}

export function useActiveSettingsPane(): SettingsPaneId {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => activePane,
    () => activePane,
  )
}

export const SettingsPaneContext = createContext<SettingsPaneId | null>(null)

// settings shown in the workspace's dialog: it carries the close and keeps the
// open page, so moving between pages stays inside it
export type SettingsDialogControl = {
  page?: string
  open(page?: string): void
  close(after?: () => void): void
}
export const SettingsInDialog = createContext<SettingsDialogControl | null>(null)

export function useOpenSettingsPage() {
  const dialog = useContext(SettingsInDialog)
  const router = useRouter()
  return (page: string) => {
    if (dialog) dialog.open(page)
    else router.push(`/settings/${page}` as never)
  }
}

const macPaneStack = style(column, { gap: 18 })

export function SettingsPane({ id, children }: SettingsPaneProps) {
  const active = useContext(SettingsPaneContext)
  if (active !== null && active !== id) return null
  return IS_MACOS ? <div {...macPaneStack}>{children}</div> : children
}
