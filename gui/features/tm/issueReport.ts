import { One } from 'one'

import { createTask } from '~/features/tasks/taskActions'
import {
  formatDiagnosticsReport,
  getDiagnosticEvents,
  getZeroDiagnostics,
  redactUrl,
  secretPresence,
  type TeamMachineDiagnosticsSnapshot,
} from '~/features/tm/diagnostics'
import type { TeamMachineConnectionDiagnostics } from '~/features/tm/store'
import { Alert } from '~/interface/platform/alert'

export function connectionSnapshot(state: TeamMachineConnectionDiagnostics): TeamMachineDiagnosticsSnapshot['connection'] {
  return {
    status: state.connection.status,
    url: redactUrl(state.connection.url),
    token: secretPresence(state.connection.token),
    pin: secretPresence(state.connection.pin),
    error: state.connection.error,
  }
}

// the desktop and web report: connection, sync and recent events, without the phone's per-session detail
export function appDiagnosticsReport(state: TeamMachineConnectionDiagnostics) {
  return formatDiagnosticsReport({
    connection: connectionSnapshot(state),
    zero: getZeroDiagnostics(),
    store: { ...state.diagnostics, version: state.version },
    runtime: {
      platform: One.platform,
      app: One.AppInfo ? `${One.AppInfo.version ?? '?'} (${One.AppInfo.build ?? '?'})` : undefined,
      route: typeof location === 'undefined' ? undefined : location.pathname,
      userAgent: typeof navigator === 'undefined' ? undefined : navigator.userAgent,
    },
    events: getDiagnosticEvents(),
  })
}

// asks what happened, then files the report as a tm-defect task carrying the diagnostics, so agents
// pick it up through the task list; the Zero mutation queues it while the daemon is away.
export function promptIssueReport(diagnostics: string, status: string) {
  Alert.prompt('What happened?', 'Your report and diagnostics go to the agents as a task.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Send', onPress: (text) => void fileIssueReport(diagnostics, status, text) },
  ])
}

async function fileIssueReport(diagnostics: string, status: string, description?: string) {
  const said = description?.trim()
  const filed = await createTask({
    title: `${One.platform} issue report (${status})${said ? `: ${said.slice(0, 80)}` : ''}`,
    body: `${said || 'No description given.'}\n\n--- diagnostics ---\n${diagnostics}`,
    labels: ['tm-defect', 'app-report'],
    priority: 2,
  })
  if (filed) Alert.alert('Report sent', 'It is now a task the agents will pick up.')
}
