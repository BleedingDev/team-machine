import { useMemo } from 'react'
import { useTeamMachineMachineRowsSelector } from '~/features/tm/store'
import type { MachineRow, TaskCounts } from '~/features/tm/zeroSchema'

function bestTaskCounts(machines: readonly MachineRow[]): TaskCounts | undefined {
  let best: TaskCounts | undefined
  for (const machine of machines) {
    const counts = machine.online ? machine.task_counts : null
    if (counts && (!best || total(counts) > total(best))) best = counts
  }
  return best
}

function selectTaskCountsKey(machines: readonly MachineRow[]): string {
  const counts = bestTaskCounts(machines)
  return counts ? `${counts.open}:${counts.in_progress}:${counts.blocked}:${counts.waiting_on_owner}` : ''
}

// a device loads only a window of task rows, so totals come from what each
// daemon publishes for its task view. machines that see the whole fleet agree,
// so the largest online view wins over one still catching up.
export function useTaskCounts(): TaskCounts | undefined {
  const key = useTeamMachineMachineRowsSelector(selectTaskCountsKey)
  return useMemo(() => {
    if (!key) return undefined
    const [open, in_progress, blocked, waiting_on_owner] = key.split(':').map(Number)
    return { open, in_progress, blocked, waiting_on_owner }
  }, [key])
}

function total(counts: TaskCounts) {
  return counts.open + counts.in_progress + counts.blocked
}
