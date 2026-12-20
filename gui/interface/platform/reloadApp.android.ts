import { flushWarmState } from 'one'
import { flushPersistedState } from '~/interface/tm/persistLifecycle'

declare function __peachCall(operation: 'androidNativeSourceCall', request: number, payload: string): boolean

const restart = JSON.stringify(['@one/Updates', 'restart', '{}', ''])

export async function reloadApp(): Promise<void> {
  await flushPersistedState()
  flushWarmState()
  // the process exits on restart, so there is no reply to register.
  if (!__peachCall('androidNativeSourceCall', 0, restart)) {
    throw new Error('Android app restart is unavailable')
  }
}
