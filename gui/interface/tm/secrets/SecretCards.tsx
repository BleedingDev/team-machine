import { style } from 'one'
import * as UI from 'one/ui'
import { memo, useEffect, useState } from 'react'
import { useInboxItem } from '~/features/tm/inbox/useInbox'
import type { InboxPayload } from '~/features/tm/inboxPayload'
import { IS_MOBILE } from '~/features/tm/platform'
import {
  declineSecret,
  fetchShownSecret,
  hasSavedSecret,
  isLink,
  secretRequestOpen,
  sendSavedSecret,
  sendSecret,
} from '~/features/tm/secrets/secretRequest'
import { secretStoreAvailable } from '~/features/tm/secrets/secretStore'
import { column, fill, row, singleLine, textSize } from '~/interface/layout'
import { openExternalUrl } from '~/interface/platform/siteActionNavigation'
import { copyText } from '~/interface/platform/siteActions'
import { showFeedback } from '~/interface/platform/toastFeedback'
import { Switch } from '../shellParts'

type SecretItem = {
  item_id: string
  session_id?: string | null
  answered_at_ms?: number | null
  payload?: InboxPayload | null
}

const MASK = '••••••••'

// the feed card behind this opens the chat on a tap; typing or copying here must not
function stopCardTap(event: { stopPropagation: () => void }) {
  event.stopPropagation()
}

const card = style(column, { gap: 'var(--c-space-2)', marginTop: 'var(--c-space-2)', minWidth: 0 })
const controls = IS_MOBILE
  ? style(column, { gap: 'var(--c-space-2)' })
  : style(row, { alignItems: 'center', gap: 'var(--c-space-2)' })
const buttons = style(row, { gap: 'var(--c-space-2)' })
const field = style(row, fill, {
  alignItems: 'center',
  gap: 'var(--c-space-2)',
  minWidth: 0,
  height: IS_MOBILE ? 44 : 30,
  paddingLeft: 'var(--c-space-3)',
  paddingRight: 'var(--c-space-1)',
  borderRadius: IS_MOBILE ? 'var(--c-radius-5)' : 8,
  backgroundColor: 'var(--color2)',
  borderWidth: 1,
  borderStyle: 'solid',
  borderColor: 'var(--color5)',
})
const fieldInput = style(fill, {
  minWidth: 0,
  padding: 0,
  borderWidth: 0,
  outlineStyle: 'none',
  backgroundColor: 'transparent',
  fontFamily: 'var(--f-family)',
  fontSize: IS_MOBILE ? 17 : 13,
  color: 'var(--color12)',
})
const fieldValue = style(fieldInput, singleLine, {
  fontFamily: 'var(--f-family-mono)',
  letterSpacing: 1,
  userSelect: 'text',
})
const button = style(row, {
  alignItems: 'center',
  justifyContent: 'center',
  minHeight: IS_MOBILE ? 44 : 30,
  padding: IS_MOBILE ? '0 var(--c-space-4)' : '0 14px',
  borderRadius: 9999,
  backgroundColor: { default: 'var(--color4)', active: 'var(--color6)' },
  opacity: { default: 1, disabled: 0.45 },
})
const mobileButton = IS_MOBILE ? style(button, fill) : button
const primaryButton = style(mobileButton, { backgroundColor: { default: 'var(--accent9)', active: 'var(--accent10)' } })
const buttonLabel = style({
  fontFamily: 'var(--f-family)',
  fontSize: IS_MOBILE ? 17 : 13,
  fontWeight: IS_MOBILE ? '600' : '500',
  color: 'var(--color12)',
  userSelect: 'none',
})
const primaryLabel = style(buttonLabel, { color: 'var(--white)' })
const toggle = style(column, { justifyContent: 'center', padding: '0 var(--c-space-2)', alignSelf: 'stretch' })
const toggleLabel = style(textSize[2], { color: 'var(--color10)', userSelect: 'none' })
const link = style(row, { alignSelf: 'flex-start', opacity: { default: 1, active: 0.6 } })
const linkLabel = style(textSize[3], { color: 'var(--blue10)' })
const note = style(textSize[2], { color: 'var(--color10)' })
const saveRow = style(row, { alignItems: 'center', justifyContent: 'space-between', gap: 'var(--c-space-3)' })
const saveLabel = style(textSize[3], { color: 'var(--color12)' })

function Button({ label, primary = false, disabled = false, onPress }: {
  label: string
  primary?: boolean
  disabled?: boolean
  onPress: () => void
}) {
  return (
    <UI.Button {...(primary ? primaryButton : mobileButton)} aria-label={label} disabled={disabled} onClick={onPress}>
      <span {...(primary ? primaryLabel : buttonLabel)}>{label}</span>
    </UI.Button>
  )
}

function OpenLink({ url }: { url: string }) {
  return (
    <UI.Button {...link} aria-label={`Open ${url}`} onClick={() => void openExternalUrl(url)}>
      <span {...linkLabel}>{`Open ${hostOf(url)} ↗`}</span>
    </UI.Button>
  )
}

function hostOf(url: string) {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

// the owner types a value for a waiting `tm app secret`; it leaves sealed to
// that command and this card never shows it again.
export const SecretRequestForm = memo(function SecretRequestForm({ item }: { item: SecretItem }) {
  const request = item.payload?.secret_request
  const [value, setValue] = useState('')
  const [visible, setVisible] = useState(false)
  const [save, setSave] = useState(false)
  const [saved, setSaved] = useState(false)
  const [phase, setPhase] = useState<'open' | 'sent' | 'declined'>('open')
  const name = request?.name
  useEffect(() => {
    if (name) void hasSavedSecret(name).then(setSaved, () => setSaved(false))
  }, [name])
  if (!request || !secretRequestOpen(item)) return null
  if (phase !== 'open') return <span {...note}>{phase === 'sent' ? 'Sent' : 'Declined'}</span>

  const settle = (next: 'sent' | 'declined', action: () => Promise<boolean>) => {
    setPhase(next)
    void action()
      .catch(() => false)
      .then((ok) => {
        if (ok) return setValue('')
        setPhase('open')
        if (next === 'sent') showFeedback('Not sent')
      })
  }
  const send = () => value && settle('sent', () => sendSecret(item, value, save))

  return (
    <div {...card} onClick={stopCardTap}>
      {request.url ? <OpenLink url={request.url} /> : null}
      {saved ? <Button label="Use saved (Face ID)" primary onPress={() => settle('sent', () => sendSavedSecret(item))} /> : null}
      <div {...controls}>
        <div {...field}>
          <input
            {...fieldInput}
            type={visible ? 'text' : 'password'}
            value={value}
            placeholder="Secret"
            aria-label={request.name}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="send"
            onChange={(event) => setValue(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') send()
            }}
          />
          <UI.Button {...toggle} aria-label={visible ? 'Hide' : 'Show'} onClick={() => setVisible(!visible)}>
            <span {...toggleLabel}>{visible ? 'Hide' : 'Show'}</span>
          </UI.Button>
        </div>
        {secretStoreAvailable ? (
          <div {...saveRow}>
            <span {...saveLabel}>Save on this iPhone</span>
            <Switch label="Save on this iPhone" checked={save} onCheckedChange={setSave} />
          </div>
        ) : null}
        <div {...buttons}>
          <Button label="Decline" onPress={() => settle('declined', () => declineSecret(item))} />
          <Button label="Send" primary={!saved} disabled={!value} onPress={send} />
        </div>
      </div>
    </div>
  )
})

// a `tm app secret --show` value: masked until the owner reveals, copies or
// opens it, fetched only then and dropped when the card unmounts.
export const SecretReveal = memo(function SecretReveal({ item }: { item: SecretItem }) {
  const shown = item.payload?.secret_shown
  const [value, setValue] = useState<string>()
  const [visible, setVisible] = useState(false)
  const [gone, setGone] = useState(false)
  const now = useMinuteClock(shown?.expires_at_ms)
  if (!shown) return null
  const minutesLeft = Math.ceil((shown.expires_at_ms - now) / 60_000)
  if (gone || minutesLeft <= 0) return <span {...note}>Expired</span>

  const load = async () => {
    if (value !== undefined) return value
    try {
      const fetched = await fetchShownSecret(item)
      setValue(fetched)
      return fetched
    } catch {
      setGone(true)
      return undefined
    }
  }
  const openUrl = shown.url ?? (value !== undefined && isLink(value) ? value : undefined)

  return (
    <div {...card} onClick={stopCardTap}>
      <div {...controls}>
        <div {...field}>
          <span {...fieldValue} aria-label={shown.name}>{visible && value !== undefined ? value : MASK}</span>
          {IS_MOBILE ? null : (
            <UI.Button {...toggle} aria-label={visible ? 'Hide' : 'Reveal'} onClick={() => void reveal()}>
              <span {...toggleLabel}>{visible ? 'Hide' : 'Reveal'}</span>
            </UI.Button>
          )}
        </div>
        <div {...buttons}>
          {IS_MOBILE ? <Button label={visible ? 'Hide' : 'Reveal'} onPress={() => void reveal()} /> : null}
          <Button label="Copy" onPress={() => void copy()} />
          {openUrl ? <Button label="Open ↗" primary onPress={() => void openExternalUrl(openUrl)} /> : null}
        </div>
      </div>
      <span {...note}>{minutesLeft > 90 ? `Expires in ${Math.round(minutesLeft / 60)} h` : `Expires in ${minutesLeft} min`}</span>
    </div>
  )

  async function reveal() {
    if (visible) return setVisible(false)
    if ((await load()) !== undefined) setVisible(true)
  }

  async function copy() {
    const text = await load()
    if (text !== undefined && (await copyText(text))) showFeedback('Copied')
  }
})

function useMinuteClock(until: number | undefined) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (until === undefined || now >= until) return
    const timer = setTimeout(() => setNow(Date.now()), Math.min(60_000, until - now))
    return () => clearTimeout(timer)
  }, [now, until])
  return now
}

/// `<Secret id="…" />` in Markdown: the card `tm app secret --show` posted, by its inbox item.
export function Secret({ id }: { id: string }) {
  const { row } = useInboxItem(id)
  return row?.payload?.secret_shown ? <SecretReveal item={row} /> : null
}
