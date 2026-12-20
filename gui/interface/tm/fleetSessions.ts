import { useTeamMachineSessionsSelector, type TeamMachineSessions } from '~/features/tm/store'
import { isLive, SESSION_STOPPING, sessionStatus } from '~/features/tm/sessionView'
import type { SessionRow } from '~/features/tm/zeroSchema'
import { isInternalDashboardSession } from './overviewModel'

// the live sessions the Fleet page counts per machine. the selector re-renders
// only when a machine's counts change.
type FleetMachineSessions = {
  counts: Map<string, number>
  activeCounts: Map<string, number>
  sessions: { session: SessionRow }[]
}

function selectFleetMachineSessions({ liveRows }: TeamMachineSessions): FleetMachineSessions {
  const counts = new Map<string, number>()
  const activeCounts = new Map<string, number>()
  const sessions: FleetMachineSessions['sessions'] = []
  for (const session of liveRows) {
    if (!isLive(session) || session.state === SESSION_STOPPING || isInternalDashboardSession(session)) continue
    sessions.push({ session })
    const key = session.execution_target?.trim() || session.machine_id
    if (key) {
      counts.set(key, (counts.get(key) ?? 0) + 1)
      if (sessionStatus(session) === 'working') {
        activeCounts.set(key, (activeCounts.get(key) ?? 0) + 1)
      }
    }
  }
  return { counts, activeCounts, sessions }
}

function sameFleetMachineCounts(a: FleetMachineSessions, b: FleetMachineSessions): boolean {
  if (a.counts.size !== b.counts.size || a.activeCounts.size !== b.activeCounts.size) return false
  for (const [id, count] of a.counts) {
    if (b.counts.get(id) !== count) return false
  }
  for (const [id, count] of a.activeCounts) {
    if (b.activeCounts.get(id) !== count) return false
  }
  return true
}

export function useFleetMachineSessions(active = true) {
  return useTeamMachineSessionsSelector(selectFleetMachineSessions, sameFleetMachineCounts, active).sessions
}
