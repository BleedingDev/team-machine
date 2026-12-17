import { useEffect, useState } from 'react'
import { useSelfLocalStatus } from '~/features/onboarding/useSelfLocalStatus'
import { TeamMachineClient } from '../api'
import { useTeamMachineConnectionValue } from '../store'

// launchd swaps the server for a network-wide one after it answers 'starting'
const RESTART_DEADLINE_MS = 50_000
const RETRY_MS = 1_000

export function usePhonePairing() {
  const { url, token, pin } = useTeamMachineConnectionValue()
  const { pendingDeviceApproval } = useSelfLocalStatus()
  const [approved, setApproved] = useState('')
  const pending = pendingDeviceApproval && pendingDeviceApproval.expires_at_ms > Date.now()
    ? pendingDeviceApproval : undefined
  const [busy, setBusy] = useState(false)
  const [qr, setQR] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    setBusy(false)
    setApproved('')
    setError('')
    setQR('')
  }, [url, token, pin])

  useEffect(() => {
    if (!busy) return
    const controller = new AbortController()
    const client = new TeamMachineClient({ baseUrl: url, token, pin })
    const deadline = Date.now() + RESTART_DEADLINE_MS
    const wait = () => new Promise((resolve) => setTimeout(resolve, RETRY_MS))
    void (async () => {
      let start = true
      for (;;) {
        // the old server refuses or answers 'starting' until the network-wide one replaces it
        const reply = await client.phonePairing(start, controller.signal).catch((failure) => {
          if (controller.signal.aborted || start) throw failure
          return undefined
        })
        if (reply?.status === 'ready') return `data:image/png;base64,${reply.qr_png}`
        start = false
        if (Date.now() > deadline) throw new Error('The local service hasn’t reconnected. Check the connection and try again.')
        await wait()
        if (controller.signal.aborted) return ''
      }
    })().then((code) => {
      if (controller.signal.aborted) return
      setQR(code)
      setBusy(false)
    }, (failure) => {
      if (controller.signal.aborted) return
      setError(failure instanceof Error ? failure.message : String(failure))
      setBusy(false)
    })
    return () => controller.abort()
  }, [busy, url, token, pin])

  return {
    qr, error, busy,
    pending: pending?.request_id === approved ? undefined : pending,
    approved: !!approved,
    onApproved: (requestId: string) => { setApproved(requestId); setQR('') },
    showCode: () => { setApproved(''); setError(''); setBusy(true) },
    hideCode: () => setQR(''),
  }
}
