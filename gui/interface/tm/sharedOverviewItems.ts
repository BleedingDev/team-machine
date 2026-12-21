import { ACCESS_LEVELS } from '~/features/tm/access/levels'
import type { SharedLink } from '~/features/tm/access/links'
import type { OverviewListItem } from './overviewGridNativeTypes'

const NO_PROJECT = 'Chats'

// each project another person shares, as its own group after this machine's own
export function sharedOverviewItems(
  links: readonly SharedLink[],
  collapsed: ReadonlySet<string> | undefined,
  query: string,
): OverviewListItem[] {
  const search = query.trim().toLowerCase()
  const out: OverviewListItem[] = []
  for (const link of links) {
    const { device } = link.member
    const owner = link.owner
    const groups = new Map<string, { name: string; chats: SharedLink['chats'][number][] }>()
    for (const chat of link.chats) {
      if (search && !chat.title.toLowerCase().includes(search)) continue
      const key = chat.project?.id ?? ''
      const group = groups.get(key)
      if (group) group.chats.push(chat)
      else groups.set(key, { name: chat.project?.name ?? NO_PROJECT, chats: [chat] })
    }
    const header = (key: string, name: string, count?: number) => {
      const id = `shared:${device}:${key}`
      const closed = collapsed?.has(id) ?? false
      out.push({
        type: 'group', id, name, owner, themeName: 'blue', workspaceGroupKey: id,
        collapsed: closed, count: closed ? count : undefined,
      })
      return closed
    }
    for (const [key, group] of groups) {
      if (header(key, group.name, group.chats.length)) continue
      for (const chat of group.chats) {
        out.push({
          type: 'shared', id: `${device}:${chat.target}`, device, target: chat.target,
          title: chat.title, detail: ACCESS_LEVELS[chat.level].label,
        })
      }
    }
    if (search || (link.status === 'ready' && groups.size) || link.status === 'connecting') continue
    if (!groups.size && header('status', owner ? `From ${owner}` : 'Shared with you')) continue
    out.push({
      type: 'shared', id: `${device}:status`, device, retry: link.status === 'offline',
      title: link.status === 'offline' ? `Can’t reach ${owner ? `${owner}’s` : 'their'} Mac`
        : link.status === 'pending' ? `Waiting for them to choose ${link.member.number}`
        : link.status === 'ended' ? 'Sharing has ended'
        : 'No chats shared yet',
      detail: link.status === 'offline' ? 'Try Again' : undefined,
    })
  }
  return out
}
