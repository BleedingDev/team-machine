import { style } from 'one'
import { column, row } from '~/interface/layout'
import { EmptyState, type EmptyArt } from '~/interface/tm/EmptyState'

// a hidden design board for the empty states, captured by `scripts/capture.ts empty`
const CASES: { id: string; art: EmptyArt; title: string; message?: string }[] = [
  { id: 'empty-chats', art: 'chats', title: 'No chats yet', message: 'Chats you start appear here.' },
  { id: 'empty-feed', art: 'feed', title: 'Nothing yet', message: 'Shares and questions from agents appear here.' },
  { id: 'empty-search', art: 'search', title: 'No matching chats' },
  { id: 'empty-code', art: 'code', title: 'No commit open', message: 'Pick a commit to see what changed.' },
]

const board = style(row, { flex: 1, flexWrap: 'wrap', gap: 16, padding: 24, alignItems: 'flex-start', backgroundColor: 'var(--background)' })
const frame = style(column, { width: 320, height: 260, alignItems: 'center', justifyContent: 'center' })

export default function EmptyStatesRoute() {
  return (
    <div {...board}>
      {CASES.map(({ id, ...entry }) => (
        <div key={id} {...frame} data-testid={id}>
          <EmptyState {...entry} />
        </div>
      ))}
    </div>
  )
}
