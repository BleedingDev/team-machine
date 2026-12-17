import { useState } from 'react'
import { fetchHomeFolders } from '~/features/workspace/workspaceFiles'
import { useWorkspaceRead } from './codeState'

// one folder browser for every surface: new chat, onboarding and the Code tab's
// look. it walks the machine's home; `initialPath` is absolute or `~`-relative.
export type FolderBrowserProps = {
  machineId: string
  initialPath?: string
  onChoose: (path: string) => void
  onCancel: () => void
}

const homes = new Map<string, string>()

function homePath(path: string | undefined, home: string | undefined) {
  const trimmed = path?.trim().replace(/\/+$/, '')
  if (!trimmed) return undefined
  if (trimmed === '~' || trimmed.startsWith('~/')) return trimmed
  if (home && (trimmed === home || trimmed.startsWith(`${home}/`))) return `~${trimmed.slice(home.length)}`
  return undefined
}

// a folder as people read it: under home as ~/…, anywhere else as is
export function displayFolderPath(path: string, home: string | undefined) {
  return homePath(path, home) ?? path
}

// the machine's home, from its folder listing
export function useMachineHome(machineId: string | undefined) {
  const listing = useWorkspaceRead(machineId ? `folders:${machineId}:~` : undefined, (client) => fetchHomeFolders(client, machineId!, '~'))
  return listing.status === 'ready' ? listing.value.home : undefined
}

export function useFolderBrowser(machineId: string, initialPath?: string) {
  const [path, setPath] = useState(() => homePath(initialPath, homes.get(machineId)) ?? '~')
  // an absolute start resolves once the first listing names home
  const [unresolved, setUnresolved] = useState(() => !!initialPath && path === '~' && initialPath.trim() !== '~')
  const listing = useWorkspaceRead(`folders:${machineId}:${path}`, (client) => fetchHomeFolders(client, machineId, path))
  if (listing.status === 'ready') {
    homes.set(machineId, listing.value.home)
    if (unresolved) {
      setUnresolved(false)
      const start = homePath(initialPath, listing.value.home)
      if (start && start !== path) setPath(start)
    }
  }
  const slash = path.lastIndexOf('/')
  const parent = slash === -1 ? undefined : path.slice(0, slash)
  return {
    path,
    entries: listing.status === 'ready' ? { status: 'ready' as const, value: listing.value.entries } : listing,
    // the absolute folder Choose returns, once listed
    chosen: listing.status === 'ready' ? listing.value.path : undefined,
    title: path === '~' ? 'Home' : path.slice(slash + 1),
    up: parent ? { label: parent === '~' ? 'Home' : parent.slice(parent.lastIndexOf('/') + 1), onPress: () => setPath(parent) } : undefined,
    open: (name: string) => setPath(`${path}/${name}`),
    // a typed path inside home opens there; any other path is returned to choose as is.
    goTo: (typed: string) => {
      const inside = homePath(typed, homes.get(machineId))
      if (inside) setPath(inside)
      return inside ? undefined : typed.trim() || undefined
    },
  }
}
