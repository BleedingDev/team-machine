import { One } from 'one'
import { FileManager, NSURL, ProcessInfo } from 'one/macos/Foundation'
import { isFixtureLaunch } from '~/features/tm/env'
import { setLocalDaemonStartup } from '~/features/tm/localDaemonStartup'
import type { LaunchDaemonPairing } from '../modules/tm-local-token/src/index'
import { LocalDaemon } from './native/LocalDaemonHost/LocalDaemon.swift'
import { MoveToApplications } from './native/MoveToApplicationsHost/MoveToApplications.swift'

export type { LaunchDaemonPairing }

let localToken: string | null = null
let pairing: LaunchDaemonPairing | null = null
export async function readInitialRoute() {
  return ProcessInfo.processInfo.environment.TM_INITIAL_ROUTE ?? ''
}

function readConnectionFile(file: InstanceType<typeof One.FileSystem.File>) {
  try {
    return file.textSync().trim()
  } catch {
    return ''
  }
}

export function hydrateLaunchConnection() {
  if (isFixtureLaunch()) return
  try {
    const { Directory, File } = One.FileSystem
    const home = ProcessInfo.processInfo.environment.TM_HOME
    const state = home !== undefined
      ? new Directory(NSURL.fileURLWithPathIsDirectory(home, true))
      : new Directory(FileManager.default.homeDirectoryForCurrentUser, '.team-machine')
    const directory = new Directory(state, 'app-pairing')
    const token = readConnectionFile(new File(state, 'serve-token'))
    const pairedUrl = readConnectionFile(new File(directory, 'url'))
    const pairedToken = readConnectionFile(new File(directory, 'token'))
    localToken = token || null
    if (pairedUrl && pairedToken) pairing = { url: pairedUrl, token: pairedToken }
  } catch {
    console.error('Could not read the Mac daemon connection files')
  }
}

export const getLocalDaemonTokenSync = () => localToken
export const getLaunchDaemonPairingSync = () => pairing

export async function startBundledDaemon() {
  if (isFixtureLaunch() || ProcessInfo.processInfo.environment.TM_HOME !== undefined) return
  // keep connection hydration pending until both the store and Zero can read the new token
  for (;;) {
    try {
      if (!(await LocalDaemon.isBundled())) return
      if (await MoveToApplications.needsMove()) {
        setLocalDaemonStartup({ status: 'move', move: () => MoveToApplications.move() })
        return
      }
      setLocalDaemonStartup({ status: 'installing' })
      const reason = await LocalDaemon.install()
      if (reason) throw new Error(reason)
      hydrateLaunchConnection()
      setLocalDaemonStartup({ status: 'running' })
      return
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      await new Promise<void>((retry) => setLocalDaemonStartup({ status: 'failed', reason, retry }))
    }
  }
}
