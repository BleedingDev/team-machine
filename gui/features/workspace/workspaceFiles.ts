import type { TeamMachineClient } from '../tm/api'
import { workspacePath, workspaceReadQuery, type WorkspaceReadOptions } from './workspacePath'
import { cloudConnectionMode, fetchActiveCloudWorkspaceFile } from '../tm/cloud/cloudConnectionRuntime'

export type WorkspaceEntry = { name: string; dir: boolean; size?: number | null }

// a folder under a machine's home; `branch` marks a git checkout.
export type HomeFolder = { name: string; branch?: string }
export type HomeFolders = { path: string; home: string; entries: HomeFolder[] }

type ReadTarget = { projectID: string } | { machineID: string }

// a read from a project's checkout or a machine's home: through the cloud edge
// when the app is connected that way, else straight from the daemon.
async function read(client: TeamMachineClient, target: ReadTarget, path: string, query: URLSearchParams) {
  if (cloudConnectionMode() !== 'edge') return client.workspaceRead(path, query)
  const response = await fetchActiveCloudWorkspaceFile({
    ...target,
    path,
    requestPath: `/api/share/view/${workspacePath(path)}`,
    query: `?${query}`,
  })
  const text = new TextDecoder('utf-8').decode(response.body)
  if (response.prelude.status < 200 || response.prelude.status >= 300) throw new Error(text || `read failed: ${response.prelude.status}`)
  return text
}

const readWorkspace = (client: TeamMachineClient, projectId: string, path: string, content: 'tree' | 'source', options?: WorkspaceReadOptions) =>
  read(client, { projectID: projectId }, path, workspaceReadQuery(projectId, content, options))

// the folders in `path` (`~` or `~/<sub>`) on the machine whose daemon serves the
// connection; over the edge, on `machineId`.
export async function fetchHomeFolders(client: TeamMachineClient, machineId: string, path: string) {
  return JSON.parse(await read(client, { machineID: machineId }, path, new URLSearchParams({ content: 'folders' }))) as HomeFolders
}

export async function fetchWorkspaceTree(client: TeamMachineClient, projectId: string, path: string) {
  const { entries } = JSON.parse(await readWorkspace(client, projectId, path || '.', 'tree')) as { entries: WorkspaceEntry[] }
  return entries
}

const previewRequests: Promise<unknown>[] = [Promise.resolve(), Promise.resolve()]

export function fetchWorkspaceSource(client: TeamMachineClient, projectId: string, path: string, options?: WorkspaceReadOptions) {
  // the daemon resolves the worktree hint and tries the primary checkout in the same read.
  const load = () => readWorkspace(client, projectId, path, 'source', options)
  if (!options?.preview) return load()
  const request = previewRequests.shift()!.then(load)
  previewRequests.push(request.then(() => {}, () => {}))
  return request
}
