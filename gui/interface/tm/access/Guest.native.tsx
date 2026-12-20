import { One, style, useKeyboardValues, useSafeAreaInsets } from 'one'
import * as UI from 'one/ui'
import { Values } from 'one/values'
import { useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import { ArrowUp, ChevronLeft, ChevronRight, Users, X } from '~/interface/icons/lucide'
import { Alert } from '~/interface/platform/alert'
import { column, fill, row, singleLine, textSize } from '~/interface/layout'
import { ACCESS_LEVELS } from '~/features/tm/access/levels'
import {
  join, sendMember, subscribeMember, type Catalog, type Member, type SharedChat, type Transcript,
} from '~/features/tm/access/member'
import { SharingDivider } from './SharingDivider'
import { GlassIconButton } from '../GlassIconButton'

const screen = style(column, fill, { backgroundColor: 'var(--color2)' })
const middle = style(column, fill, { alignItems: 'center', justifyContent: 'center', padding: 28, gap: 16 })
const heading = style(row, { alignItems: 'center', padding: 16, gap: 6 })
const centered = style(column, fill, { alignItems: 'center', gap: 3 })
const title = style(textSize[5], singleLine, { fontSize: 17, fontWeight: '600', color: 'var(--color12)' })
const muted = style(textSize[3], { fontSize: 13, color: 'var(--color10)' })
const body = style(textSize[5], { fontSize: 17, lineHeight: '23px', color: 'var(--color12)' })
const description = style(body, { textAlign: 'center', color: 'var(--color10)' })
const digit = style(body, { fontWeight: '600', fontSize: 72, lineHeight: '86px', fontVariantNumeric: 'tabular-nums' })
const item = style(row, { alignItems: 'center', gap: 10, padding: 16, backgroundColor: 'var(--color1)', borderRadius: 18 })
const itemTitle = style(title, fill)
const section = style(column, { padding: 18, gap: 12 })
const turn = style(column, { gap: 5, paddingTop: 8 })
const author = style(muted, { fontWeight: '600' })
const bar = style(item, { margin: 12, padding: 8, paddingLeft: 18, paddingRight: 12, minHeight: 52, borderRadius: 26, justifyContent: 'center' })
const input = style(body, fill, { backgroundColor: 'transparent', borderWidth: 0, outlineWidth: 0 })
const action = style(row, { padding: 8, alignItems: 'center', justifyContent: 'center' })
const stored = 'tm.access.member'
const secure = { keychainAccessible: 'whenUnlockedThisDeviceOnly', keychainService: 'dev.tamagui.agentbus.access' } as const
export async function savedMember(): Promise<Member | null> {
  const value = await One.SecureStore.getItem(stored, secure)
  return value ? JSON.parse(value) : null
}

export function Guest({ invitation, exit }: { invitation: string | Member; exit: () => void }) {
  const insets = useSafeAreaInsets()
  const [member, setMember] = useState<Member | null>(typeof invitation === 'string' ? null : invitation)
  const [catalog, setCatalog] = useState<Catalog>()
  const [selection, select] = useState<string>()
  const [offline, setOffline] = useState(false)
  const [session, reconnect] = useState(0)
  useEffect(() => {
    if (typeof invitation !== 'string') return
    let active = true
    void savedMember().then(async saved => active && join(invitation, saved)).then(async result => {
      if (!result || !active) return
      await One.SecureStore.setItem(stored, JSON.stringify(result), secure)
      if (active) setMember(result)
    }).catch(() => { if (active) setOffline(true) })
    return () => { active = false }
  }, [invitation])
  useEffect(() => {
    if (!member) return
    setOffline(false)
    const close = subscribeMember<Catalog>(member, null, value => {
      setCatalog(value)
      if ('ended' in value) void One.SecureStore.deleteItem(stored, secure)
    }, () => setOffline(true))
    const resume = One.AppState.subscribe(state => {
      if (state === 'active') {
        setCatalog(undefined)
        reconnect(n => n + 1)
      }
    })
    return () => { close(); resume() }
  }, [member, session])
  const approved = catalog && 'grants' in catalog ? catalog : null
  const chats = new Map<string, SharedChat>()
  for (const row of approved?.grants ?? []) {
    if (!chats.has(row.target) || row.level === 'write') chats.set(row.target, row)
  }
  const selected = selection && chats.get(selection)
  const owner = approved?.owner
  const back = () => select(undefined)
  function leave() {
    if (!member || (catalog && 'ended' in catalog)) return exit()
    Alert.alert('Leave sharing?', 'You’ll need another invitation to return on this device.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Leave', style: 'destructive', onPress: () => {
        void One.SecureStore.deleteItem(stored, secure).then(exit)
      } },
    ])
  }
  let content: ReactNode
  if (catalog && 'ended' in catalog) {
    content = <Notice text="Sharing has ended." />
  } else if (offline) {
    content = <Notice text={member ? 'Connection lost' : 'Couldn’t open this invitation.'}>
      {member && <UI.Button {...action} onClick={() => { setCatalog(undefined); reconnect(n => n + 1) }}>Reconnect</UI.Button>}
    </Notice>
  } else if (!member || !catalog) {
    content = <Notice text="Connecting…" />
  } else if ('pending' in catalog) {
    content = <Notice text="Match this number">
      <span {...digit}>{member.number}</span>
      <span {...description}>Ask the person who invited you to choose this number in People.</span>
      <span {...muted}>Waiting for approval…</span>
    </Notice>
  } else if (selection) {
    content = selected
      ? <Chat key={selected.generation + session} chat={selected} member={member} owner={catalog.owner} />
      : <Notice text={catalog.owner + ' stopped sharing this chat.'} />
  } else {
    content = chats.size === 0 ? <Notice text="No chats shared with you." /> : (
      <UI.Scroll><div {...section}>
        {[...chats.values()].sort((a, b) => Number(b.bot) - Number(a.bot)).map(chat => (
          <UI.Button key={chat.target} {...item} onClick={() => select(chat.target)} aria-label={chat.title}>
            <span {...itemTitle}>{chat.title}</span>
            <span {...muted}>{ACCESS_LEVELS[chat.level].label}</span>
            <ChevronRight size={16} color="color9" />
          </UI.Button>
        ))}
      </div></UI.Scroll>
    )
  }
  return (
    <div {...screen} style={{ paddingTop: insets.top }}>
      <div {...heading}>
        {selection
          ? <GlassIconButton label="Back" onPress={back} size={44}><ChevronLeft size={20} color="color12" /></GlassIconButton>
          : <GlassIconButton label="Leave sharing" size={44} onPress={leave}><X size={20} color="color12" /></GlassIconButton>}
        <div {...centered}>
          <span {...title}>{selected ? selected.title : owner ? 'From ' + owner : 'Team Machine'}</span>
          {selected && <span {...muted}>From {owner}, {ACCESS_LEVELS[selected.level].label}</span>}
        </div>
        <div style={{ width: 44 }} />
      </div>
      {content}
    </div>
  )
}

function Notice({ text, children }: { text: string; children?: ReactNode }) {
  return <div {...middle}><Users size={34} color="color10" /><span {...description}>{text}</span>{children}</div>
}

function Chat({ member, chat, owner }: { member: Member; chat: SharedChat; owner: string }) {
  const [feed, setFeed] = useState<Transcript>({ messages: [], question: null })
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [closed, setClosed] = useState(false)
  const scroll = useRef<ComponentRef<typeof UI.Scroll>>(null)
  const { height } = useKeyboardValues()
  const { bottom } = useSafeAreaInsets()
  const motion = useMemo(() => ({ paddingBottom: Values.max(bottom, height) }), [bottom, height])
  useEffect(() => subscribeMember<Transcript>(member, chat, row => {
    setFeed(previous => ({ ...row, messages: previous.messages.concat(row.messages) }))
    requestAnimationFrame(() => scroll.current?.scrollToEnd({ animated: false }))
  }, () => setClosed(true)), [member, chat.target, chat.generation])
  async function submit() {
    if (!draft.trim() || sending) return
    setSending(true)
    setError('')
    try {
      await sendMember(member, chat, draft, feed.question?.id)
      setDraft('')
      One.Keyboard.dismiss()
    } catch {
      setError('Couldn’t send this message.')
    } finally {
      setSending(false)
    }
  }
  if (closed) return <Notice text="This chat is unavailable." />
  return <div {...screen} motion={motion}>
    <UI.Scroll ref={scroll} style={{ flex: 1 }}>
      <div {...section}>
        <SharingDivider text={owner + ' shared from here'} />
        {feed.messages.map(message => <div {...turn} key={message.seq}>
          <span {...author}>{message.author === 'assistant' ? chat.title : message.author === 'Owner' ? owner : message.author}</span>
          <span {...body}>{message.text}</span>
        </div>)}
        {feed.question && <span {...body}>{feed.question.prompt}</span>}
        {error && <span {...muted}>{error}</span>}
      </div>
    </UI.Scroll>
    <div {...bar}>
      {chat.level === 'read' ? <span {...description}>View only</span> : <>
        <input {...input} value={draft} placeholder={feed.question ? 'Answer' : 'Message'} aria-label="Message"
          onChange={event => setDraft(event.currentTarget.value)} onKeyDown={event => { if (event.key === 'Enter') void submit() }} />
        <UI.Button {...action} aria-label="Send" disabled={sending || !draft.trim()} onClick={() => void submit()}>
          <ArrowUp size={20} color={draft.trim() ? 'color12' : 'color8'} />
        </UI.Button>
      </>}
    </div>
  </div>
}
