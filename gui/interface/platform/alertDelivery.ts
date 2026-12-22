import type { ApiWsEvent } from '~/features/tm/api'
import { inboxItemById } from '~/features/tm/data/inbox_item/queries'
import { zero } from '~/features/tm/zeroClient'
import { zeroClientAvailable } from '~/features/tm/zeroClientGate'
import { shareFromInboxItem } from '~/interface/tm/inboxFeedModel'
import { openSessionMention } from '~/interface/tm/openSessionMention'
import { feedPreviewText } from '~/interface/tm/textUtils'
import { isSplitShareable, openShareInSideSplit } from '~/interface/tm/workspace/splitState'
import { alertOrigin } from './alertOrigin'
import { showToast } from './toast'
import { sendStrongAlert } from './strongAlert'
import { chatOnScreen } from '~/interface/tm/workspace/chats/visibleChat'

// cold-launch notification deep-linking is native-only; no-op on web so the
// native gate's mounted-effect call typechecks against this shared surface.
export async function consumeInitialAlertNotification() {}

// opens the sender's chat, with what it shared beside it
async function openAlert(sessionId: string, itemId: string | null | undefined) {
  const row = itemId && zeroClientAvailable()
    ? await zero.run(inboxItemById({ id: itemId }), { type: 'complete' }).catch(() => undefined)
    : undefined
  const share = row && shareFromInboxItem(row, new Map())
  if (share && isSplitShareable(share)) openShareInSideSplit(share)
  openSessionMention(sessionId)
}

export function handleTeamMachineAlertFrame(frame: ApiWsEvent) {
  if (!('type' in frame) || frame.type !== 'alert') return
  if (chatOnScreen(frame.session_id)) return
  const origin = alertOrigin(frame)
  const { session_id: sessionId, item_id: itemId } = frame
  const preview = feedPreviewText(frame.message)
  showToast(frame.title, {
    description: preview === frame.title ? undefined : preview,
    // a share or question is news, not a warning
    type: itemId ? undefined : frame.tier === 'strong' ? 'warning' : 'info',
    duration: frame.tier === 'strong' ? 8_000 : 4_000,
    meta: itemId ? frame.session_label ?? origin : origin ? `from ${origin}` : undefined,
    onPress: sessionId ? () => void openAlert(sessionId, itemId) : undefined,
  })

  if (frame.tier === 'strong') sendStrongAlert(frame.title, frame.message, origin || undefined, frame.session_id ?? undefined)
}
