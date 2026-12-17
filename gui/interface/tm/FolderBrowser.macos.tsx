import { NSApplication, NSApplication_ModalResponse, NSOpenPanel } from 'one/macos/AppKit'
import { FileManager } from 'one/macos/Foundation'
import { useEffect } from 'react'
import { defaultTeamMachineUrl } from '~/features/tm/api'
import { isLoopbackDaemonUrl } from '~/features/tm/localDaemonToken'
import { useTeamMachineMachineRowsSelector } from '~/features/tm/store'
import type { MachineRow } from '~/features/tm/zeroSchema'
import { FolderBrowserDialog } from './FolderBrowserDialog'
import type { FolderBrowserProps } from './folderBrowserState'
import { useLatestRef } from './useStableCallback'

const selectSelfId = (rows: readonly MachineRow[]) => rows.find((row) => row.role === 'self')?.machine_id

// this Mac's own folders open in its open panel; another machine's come from its daemon
export function FolderBrowser(props: FolderBrowserProps) {
  const selfId = useTeamMachineMachineRowsSelector(selectSelfId)
  const onThisMac = props.machineId === selfId && isLoopbackDaemonUrl(defaultTeamMachineUrl())
  return onThisMac ? <OpenPanel {...props} /> : <FolderBrowserDialog {...props} />
}

// one panel at a time: a remount while it is open (StrictMode) waits on the same one
let open: Promise<string | null> | undefined

function OpenPanel({ initialPath, onChoose, onCancel }: FolderBrowserProps) {
  const latest = useLatestRef({ initialPath, onChoose, onCancel })
  useEffect(() => {
    let live = true
    open ??= chooseFolder(latest.current.initialPath).finally(() => {
      open = undefined
    })
    open.then(
      (path) => {
        if (!live) return
        if (path) latest.current.onChoose(path)
        else latest.current.onCancel()
      },
      () => {
        if (live) latest.current.onCancel()
      },
    )
    return () => {
      live = false
    }
  }, [latest])
  return null
}

const fileURL = (path: string) => `file://${path.split('/').map(encodeURIComponent).join('/')}/`

async function chooseFolder(initialPath: string | undefined) {
  const home = FileManager.default.homeDirectoryForCurrentUser
  const start = initialPath?.startsWith('/') ? fileURL(initialPath)
    : initialPath?.startsWith('~/') ? `${home.replace(/\/$/, '')}/${initialPath.slice(2).split('/').map(encodeURIComponent).join('/')}/`
    : home
  const panel = await NSOpenPanel.init()
  await panel.setCanChooseDirectories(true)
  await panel.setCanChooseFiles(false)
  await panel.setCanCreateDirectories(true)
  await panel.setAllowsMultipleSelection(false)
  await panel.setPrompt('Choose')
  await panel.setDirectoryURL(start)
  const window = await (await NSApplication.shared).keyWindow
  const okay = await NSApplication_ModalResponse.OK
  const response = window ? await panel.beginSheetModal(window) : await panel.begin()
  if (response !== okay) return null
  const [url] = await panel.urls
  return url ? decodeURIComponent(new URL(url).pathname).replace(/(.)\/$/, '$1') : null
}
