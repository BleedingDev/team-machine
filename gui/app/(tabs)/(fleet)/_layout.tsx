import { FleetDetail, FleetSidebar } from '~/screens/tabs/FleetTab'
import { WorkspaceRouteLayout } from '~/interface/tm/workspace/WorkspaceRoutes'

const section = { id: 'fleet', Sidebar: FleetSidebar, Detail: FleetDetail } as const

export default function FleetLayout() {
  return <WorkspaceRouteLayout section={section} />
}
