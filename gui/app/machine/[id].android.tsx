import { Stack, useParams } from 'one'
import { scrollY } from '~/interface/layout'
import { FleetMachine } from '~/screens/tabs/FleetTab'

export default function MachineRoute() {
  const { id } = useParams<{ id: string }>()
  return (
    <div {...scrollY} data-testid="machine-detail-screen">
      <Stack.Screen options={{ title: '', headerTransparent: false }} />
      <FleetMachine id={id ?? ''} />
    </div>
  )
}
