import { style } from 'one'
import * as UI from 'one/ui'
import { useState } from 'react'
import { TeamMachineClient } from '~/features/tm/api'
import { displayTrustedDeviceFingerprint } from '~/features/tm/cloud/trustedDeviceClient'
import type { usePhonePairing } from '~/features/tm/cloud/usePhonePairing'
import type { FleetConfiguration } from '~/features/tm/fleetPolicy'
import { useTeamMachineConnectionValue } from '~/features/tm/store'
import { column, row, textSize } from '~/interface/layout'

type Pairing = ReturnType<typeof usePhonePairing>

export function pairingHint({ pending, approved, qr }: Pairing) {
  if (pending) return 'Check the fingerprint on your phone before you approve.'
  if (approved) return 'Phone approved. You can finish connecting on your phone.'
  return qr
    ? 'Open Team Machine on your phone and choose Scan QR Code. Keep this code private.'
    : 'Showing a code lets your phone connect over the local network. Team Machine may briefly reconnect.'
}

export function PhonePairing({ pairing }: { pairing: Pairing }) {
  const request = pairing.pending
  if (request) {
    return <Approval key={request.request_id} request={request} onApproved={pairing.onApproved} />
  }
  if (pairing.error) return <span {...failure}>{pairing.error}</span>
  if (!pairing.qr) return null
  return (
    <div {...code}>
      <img {...qr} alt="Phone pairing QR code" src={pairing.qr} />
    </div>
  )
}

function Approval({ request, onApproved }: {
  request: NonNullable<FleetConfiguration['pending_device_approval']>
  onApproved: Pairing['onApproved']
}) {
  const { url, token } = useTeamMachineConnectionValue()
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function approve() {
    setBusy(true)
    setError('')
    try {
      await new TeamMachineClient({ baseUrl: url, token }).approveTrustedDevice(
        request.request_id, request.key_fingerprint, pin || undefined,
      )
      onApproved(request.request_id)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPin('')
      setBusy(false)
    }
  }

  return (
    <div {...details}>
      <span {...message}>
        Approving gives this phone access to {request.direct ? 'this computer' : 'your Team Machine network'}.
      </span>
      <span {...fingerprint}>{displayTrustedDeviceFingerprint(request.key_fingerprint)}</span>
      {request.verification === 'pin' ? (
        <input type="password" aria-label="Team Machine PIN" placeholder="Team Machine PIN"
          value={pin} onChange={(event) => setPin(event.currentTarget.value)} />
      ) : null}
      {request.verification ? (
        <UI.Button {...action} disabled={busy || (request.verification === 'pin' && !pin)}
          onClick={() => void approve()}>
          <span {...message}>{busy ? 'Verifying…' : 'Approve'}</span>
        </UI.Button>
      ) : <span {...failure}>Set up a Team Machine PIN on this computer to approve devices.</span>}
      {error ? <span {...failure}>{error}</span> : null}
    </div>
  )
}

const code = style(column, { alignItems: 'center', width: '100%' })
const qr = style({ width: 240, height: 240, maxWidth: '100%', objectFit: 'contain' })
const details = style(column, { gap: 12, width: '100%' })
const message = style(textSize[3], { color: 'var(--color12)' })
const failure = style(textSize[2], { color: 'var(--red10)' })
const fingerprint = style(textSize[3], { fontFamily: 'monospace', color: 'var(--color12)' })
const action = style(row, {
  alignSelf: 'flex-start', alignItems: 'center', height: 32, paddingInline: 14, borderRadius: 8,
  backgroundColor: { default: 'var(--color4)', hover: 'var(--color5)', active: 'var(--color6)' },
})
