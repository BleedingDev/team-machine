import { TeamMachineClient } from '../api'
import { answerInboxItem } from '../inbox/inboxActions'
import type { InboxPayload } from '../inboxPayload'
import { encryptionRandomBytes } from '../encryption/random'
import { sealSecret } from './sealSecret'
import { listSecretNames, readSecret, saveSecret, secretStoreAvailable } from './secretStore'

type SecretItem = {
  item_id: string
  session_id?: string | null
  answered_at_ms?: number | null
  payload?: InboxPayload | null
}

/// a `tm app secret` question the asking command still waits on: only that
/// process holds the key that opens the answer.
export function secretRequestOpen(item: SecretItem) {
  return !!item.payload?.secret_request && item.payload.awaiting_answer !== false && item.answered_at_ms == null
}

/// a value saved under this name on this device, read behind Face ID.
export async function hasSavedSecret(name: string) {
  return secretStoreAvailable && (await listSecretNames()).includes(name)
}

/// sends `value` sealed to the asking command; `save` also keeps it on this phone.
export async function sendSecret(item: SecretItem, value: string, save = false) {
  const request = item.payload?.secret_request
  if (!request || !value) return false
  if (save && secretStoreAvailable) await saveSecret(request.name, value)
  return answerInboxItem({
    id: item.item_id,
    text: sealSecret(request.public_key, item.item_id, value, encryptionRandomBytes),
  })
}

/// sends the value saved under the request's name; false when Face ID was cancelled.
export async function sendSavedSecret(item: SecretItem) {
  const name = item.payload?.secret_request?.name
  if (!name) return false
  const value = await readSecret(name, `Send “${name}” to an agent`).catch(() => null)
  return value ? sendSecret(item, value) : false
}

export function declineSecret(item: SecretItem) {
  return answerInboxItem({ id: item.item_id, text: 'Declined' })
}

/// a `tm app secret --show` value from the machine that keeps it. throws once it expired.
export async function fetchShownSecret(item: SecretItem) {
  if (!item.session_id) throw new Error('This secret has no session')
  const { value } = await new TeamMachineClient().shownSecret(item.session_id, item.item_id)
  return value
}

export function isLink(value: string) {
  return /^https?:\/\/\S+$/.test(value)
}
