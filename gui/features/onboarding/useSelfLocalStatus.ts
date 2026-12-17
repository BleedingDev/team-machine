import { useTeamMachineMachineRowsSelector } from '~/features/tm/store'
import type { MachineRow } from '~/features/tm/zeroSchema'
import { useMachineConfigCatalogRow } from '~/features/workspace/useWorkspace'

const selectSelfMachine = (rows: readonly MachineRow[]) => rows.find((item) => item.role === 'self')

// the connected machine and what it reports about its providers and recent folders
export function useSelfLocalStatus() {
  const machine = useTeamMachineMachineRowsSelector(selectSelfMachine)
  const { row: catalog } = useMachineConfigCatalogRow(machine?.machine_id, undefined)
  return {
    machine,
    localStatus: catalog?.fleet_configuration?.local_status,
    pendingDeviceApproval: catalog?.fleet_configuration?.pending_device_approval,
  }
}
