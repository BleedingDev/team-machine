import { style } from 'one'
import * as UI from 'one/ui'
import type { ReactNode } from 'react'
import { column, textSize } from '~/interface/layout'
import { closeInvite, leaveLink, openInvite, useOpenInvite, useSharedLinks } from '~/features/tm/access/links.native'
import { Dialog } from '~/ui/Dialog'

const page = style(column, { alignItems: 'center', paddingHorizontal: 28, paddingTop: 4, gap: 8 })
const heading = style(textSize[5], { fontSize: 17, fontWeight: '600', textAlign: 'center', color: 'var(--color12)' })
const text = style(textSize[4], { fontSize: 15, lineHeight: '21px', textAlign: 'center', color: 'var(--color10)' })
const digit = style({ fontWeight: '600', fontSize: 64, lineHeight: '70px', fontVariantNumeric: 'tabular-nums', color: 'var(--color12)' })

// an invitation opens over whatever this phone already shows, its own Mac included
export function InviteSheet() {
  const invite = useOpenInvite()
  const link = useSharedLinks().find((entry) => entry.member.device === invite?.device)
  let content: ReactNode = null
  if (invite?.failed === 'used') {
    content = <>
      <span {...heading}>This invitation can’t be used</span>
      <span {...text}>Invitations work once and expire within a day. Ask for a new one.</span>
    </>
  } else if (invite?.failed) {
    content = <>
      <span {...heading}>Couldn’t reach their Mac</span>
      <span {...text}>It may be asleep or offline, or this phone has no connection.</span>
      <UI.Button onClick={() => void openInvite(invite.url)}>Try Again</UI.Button>
    </>
  } else if (link) {
    content = <>
      <span {...heading}>Match this number</span>
      <span {...digit}>{link.member.number}</span>
      <span {...text}>Ask the person who invited you to choose this number. Their chats then appear on Home.</span>
    </>
  } else if (invite) {
    content = <span {...text}>Connecting…</span>
  }
  // Done keeps waiting in the background. Leave gives the invitation up.
  const waiting = !!link && link.status !== 'ready'
  return (
    <Dialog
      open={!!invite}
      onOpenChange={(open) => { if (!open) closeInvite() }}
      title="Invitation"
      primary={{ label: 'Done', onPress: closeInvite }}
      leading={waiting ? { label: 'Leave', destructive: true, onPress: () => void leaveLink(link.member.device) } : undefined}
    >
      <div {...page}>{content}</div>
    </Dialog>
  )
}
