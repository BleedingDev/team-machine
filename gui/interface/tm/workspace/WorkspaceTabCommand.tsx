import { useCommand } from 'one'
import { useIsTabActive, type ShellTabId } from './workspaceSignals'

export function WorkspaceTabCommand({
  tab,
  id,
  onRun,
  enabled = true,
}: {
  tab: ShellTabId
  id: string
  onRun: () => void
  enabled?: boolean
}) {
  const active = useIsTabActive(tab)
  useCommand(id, onRun, { enabled: active && enabled })
  return null
}
