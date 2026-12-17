import type { RestartPolicy } from '~/features/tm/zeroSchema'

export const throttleMinutes = [1, 5, 10, 20, 30, 60, 0] as const
export const restartLabels = {
  off: 'Off',
  same_group: 'Same group',
  same_model: 'Same model',
} satisfies Record<RestartPolicy, string>
export const restartPolicies = Object.keys(restartLabels) as RestartPolicy[]

export function formatMinutes(minutes: number) {
  if (minutes === 0) return 'Off'
  if (minutes < 1) return `${Math.round(minutes * 60)} sec`
  return `${Math.round(minutes * 10) / 10} min`
}
