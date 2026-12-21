import type { Member, SharedChat } from './member'

// another person's Team Machine that shares chats with this device
export type SharedLink = {
  member: Member
  status: 'connecting' | 'pending' | 'ready' | 'offline' | 'ended'
  owner?: string
  chats: readonly SharedChat[]
}
// an invitation being opened: joining, waiting for the owner to match its number, or failed
export type OpenInvite = { url: string; device?: string; failed?: 'used' | 'unreachable' }

const none: readonly SharedLink[] = []
export const useSharedLinks = () => none
