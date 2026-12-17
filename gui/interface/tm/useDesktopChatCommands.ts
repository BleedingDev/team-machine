import { useCommand } from 'one'
import { useCurrent } from 'one/values'
import { useEffect, useMemo, useState } from 'react'
import { isLive } from '~/features/tm/sessionView'
import type { SessionRow } from '~/features/tm/zeroSchema'
import { adjacentChatSessionId, getMainChatOrder, useMainChatOrder } from './mobile/mainChatOrder'
import { useWorkspaceWindow } from './useWorkspaceWindow'
import { activeChatRouteId, requestedChatId } from './workspace/workspaceSignals'

export function useDesktopChatCommands(
  selectedId: string,
  session: SessionRow | undefined,
  openSession: (id: string) => void,
  active = true,
) {
  const terminalId = session && isLive(session) ? session.id : undefined
  const openWindow = useWorkspaceWindow()
  const visibleOrder = useMainChatOrder()
  const [lastSelectedId, setLastSelectedId] = useState<string | undefined>(() => selectedId || undefined)
  useEffect(() => {
    if (selectedId) setLastSelectedId(selectedId)
  }, [selectedId])
  const cursor = useCurrent(requestedChatId) ?? selectedId

  function moveHistory(offset: number) {
    // key repeat can outrun the render that publishes the previous selection.
    const current = requestedChatId.get() ?? activeChatRouteId.get()
    const target = adjacentChatSessionId(current, offset, getMainChatOrder(), lastSelectedId)
    if (target) openSession(target)
  }
  const canGoBack = adjacentChatSessionId(cursor, -1, visibleOrder, lastSelectedId) !== undefined
  const canGoForward = adjacentChatSessionId(cursor, 1, visibleOrder, lastSelectedId) !== undefined
  useCommand('chat.previous', () => moveHistory(-1), { enabled: active && canGoBack })
  useCommand('chat.next', () => moveHistory(1), { enabled: active && canGoForward })
  useCommand('terminal.detach', () => terminalId && openWindow({ kind: 'terminal', id: terminalId }), {
    enabled: active && !!terminalId,
  })
  return useMemo(
    () => ({ currentId: lastSelectedId }),
    [lastSelectedId],
  )
}
