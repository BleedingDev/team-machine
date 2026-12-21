import { xchacha20poly1305 } from '@noble/ciphers/chacha.js'
import { x25519 } from '@noble/curves/ed25519.js'
import { hmac } from '@noble/hashes/hmac.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { decodeBase64URL, encodeBase64URL } from '../encryption/encoding'
import { encryptionRandomBytes } from '../encryption/random'
import type { AccessLevel } from './levels'

export type Member = { origin: string; device: string; key: string; number: number }
export type SharedChat = {
  target: string
  title: string
  generation: string
  level: AccessLevel
  bot: boolean
  project?: { id: string; name: string }
}
export type Catalog = { pending: true } | { ended: true } | { owner: string; grants: SharedChat[] }
export type Transcript = {
  messages: { seq: number; author: string; text: string }[]
  question: { id: string; prompt: string } | null
}
type Packet = { id: string; nonce: number[]; body: string; public?: number[] }
type Address = Pick<Member, 'origin' | 'key'>
const bytes = (value: string) => new TextEncoder().encode(value)
const path = '/api/access/member'

export class RequestRefused extends Error {
  constructor(readonly final: boolean) {
    super('This request is unavailable.')
  }
}
export const joinLink = /^team-machine(?:-dev)?:\/\/join\/?#([A-Za-z0-9_-]+)$/

function seal(id: string, key: Uint8Array, request: object): Packet {
  const nonce = encryptionRandomBytes(24)
  const cipher = xchacha20poly1305(key, nonce, bytes(id))
  return { id, nonce: [...nonce], body: encodeBase64URL(cipher.encrypt(bytes(JSON.stringify(request)))) }
}

function open(key: string, packet: Packet, aad: string) {
  const cipher = xchacha20poly1305(decodeBase64URL(key, 32), new Uint8Array(packet.nonce), bytes(aad))
  return JSON.parse(new TextDecoder().decode(cipher.decrypt(decodeBase64URL(packet.body))))
}

async function exchange(address: Address, packet: Packet) {
  const result = await fetch(address.origin + path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(packet),
    credentials: 'omit', redirect: 'error',
  })
  // the owner's machine refuses with a 4xx; the relay answers 5xx while that machine is away
  if (!result.ok) throw new RequestRefused(result.status < 500)
  return open(address.key, await result.json(), encodeBase64URL(new Uint8Array(packet.nonce)))
}

export async function join(link: string, saved: readonly Member[]): Promise<Member> {
  const encoded = joinLink.exec(link)?.[1]
  if (!encoded || encoded.length > 4096) throw new RequestRefused(true)
  const { origin, invite, owner } = JSON.parse(new TextDecoder().decode(decodeBase64URL(encoded)))
  if (typeof origin !== 'string' || !/^https:\/\/[a-z0-9.-]+(:\d+)?\/?$/i.test(origin) ||
    typeof invite !== 'string' || !/^i_[a-f0-9]{32}$/.test(invite) ||
    !Array.isArray(owner) || owner.length !== 32 || !owner.every(n => Number.isInteger(n) && n >= 0 && n <= 255)) {
    throw new RequestRefused(true)
  }
  const relay = origin.replace(/\/$/, '')
  const device = 'd_' + invite
  const held = saved.find((member) => member.device === device && member.origin === relay)
  if (held) return held
  const privateKey = encryptionRandomBytes(32)
  const secret = x25519.getSharedSecret(privateKey, new Uint8Array(owner))
  const key = hmac(sha256, secret, bytes('tm-access-v1:' + invite))
  const packet = seal(invite, key, { op: 'join' })
  packet.public = [...x25519.getPublicKey(privateKey)]
  const address = { origin: relay, key: encodeBase64URL(key) }
  const { number } = await exchange(address, packet)
  if (!Number.isInteger(number) || number < 10 || number > 99) throw new Error('Invalid response')
  return { ...address, device, number }
}

function request(member: Member, action: object) {
  return seal(member.device, decodeBase64URL(member.key, 32), { ...action, clock: Date.now() })
}

export function sendMember(member: Member, chat: SharedChat, text: string, question?: string) {
  return exchange(member, request(member, {
    op: question ? 'answer' : 'message', target: chat.target, generation: chat.generation, text, question,
  }))
}

export function subscribeMember<T extends Catalog | Transcript>(
  member: Member, chat: SharedChat | null, receive: (value: T) => void, closed: () => void,
) {
  const socket = new WebSocket(member.origin.replace(/^https:/, 'wss:') + path)
  let index = 0
  let nonce: string
  let active = true
  function stop() {
    active = false
    socket.close()
  }
  socket.onopen = () => {
    if (!active) return
    const packet = request(member, chat
      ? { op: 'view', target: chat.target, generation: chat.generation }
      : { op: 'list' })
    nonce = encodeBase64URL(new Uint8Array(packet.nonce))
    socket.send(JSON.stringify(packet))
  }
  socket.onmessage = event => {
    if (!active) return
    try {
      receive(open(member.key, JSON.parse(event.data), 'stream:' + nonce + ':' + index++))
    } catch {
      stop()
      closed()
    }
  }
  socket.onclose = () => { if (active) closed() }
  return stop
}
