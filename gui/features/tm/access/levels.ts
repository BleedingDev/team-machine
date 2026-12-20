// what each level allows. adding a permission kind is one entry here.
export const ACCESS_LEVELS = {
  read: { label: 'View only', allows: ['view'] },
  write: { label: 'Can message', allows: ['view', 'message', 'interrupt', 'answer'] },
} as const
export type AccessLevel = keyof typeof ACCESS_LEVELS
export const ACCESS_LEVEL_IDS = Object.keys(ACCESS_LEVELS) as AccessLevel[]
