// what each level allows. adding a permission kind is one entry here.
export const ACCESS_LEVELS = {
  read: { label: 'View only', allows: ['view'] },
  write: { label: 'Can message', allows: ['view', 'message', 'interrupt', 'answer'] },
} as const
export type AccessLevel = keyof typeof ACCESS_LEVELS
export const ACCESS_LEVEL_IDS = Object.keys(ACCESS_LEVELS) as AccessLevel[]

export type AccessGrant = {
  person: string
  target: string
  title: string
  level: AccessLevel
  helpers: boolean
  root: string
  scope: string
  since: number
  position: number
}
export type AccessPerson = { id: string; name: string }
export type AccessInvite = { id: string; name: string; choices: number[] | null; scope: string | null }
export type AccessState = {
  people: AccessPerson[]
  grants: AccessGrant[]
  invites: AccessInvite[]
  revision: number
}
export type AccessEdit =
  | { op: 'grant'; person: string; scope: string; level: AccessLevel }
  | { op: 'helpers'; target: string; helpers: boolean }
  | { op: 'revoke'; person: string; scope?: string }
  | { op: 'match'; invite: string; number: number }
