import { useParams } from 'one'
import { SessionTerminalScreen } from '~/interface/tm/mobile/next/SessionTerminalScreen.native'

export default function SessionTerminalRoute() {
  const { id, title } = useParams<{ id?: string; title?: string }>()
  return <SessionTerminalScreen sessionId={id ?? ''} title={title} />
}
