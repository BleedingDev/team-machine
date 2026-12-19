import { useEffect, useState } from 'react'
import { TeamMachineClient } from '~/features/tm/api'
import { beginOnboardingSession, endOnboardingSession } from '~/features/onboarding/onboardingModel'
import type { ProviderSetupRow } from '~/features/tm/fleetPolicy'
import { placeholderSessionRow } from '~/features/tm/sessionView'
import { useTeamMachineCommands, useTeamMachineConnectionValue } from '~/features/tm/store'
import type { MachineRow, SessionRow } from '~/features/tm/zeroSchema'

export type ProviderTerminal = { providerId: string; sessionId: string; title: string }

// install and sign-in run the provider's own command in a terminal session on
// the machine, so the same step works from the Mac, the browser and the phone
export function useProviderTerminal(machine: MachineRow | undefined) {
  const connection = useTeamMachineConnectionValue()
  const commands = useTeamMachineCommands()
  const [terminal, setTerminal] = useState<ProviderTerminal>()
  const [busyId, setBusyId] = useState<string>()
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')
  const live = connection.status === 'live'

  async function recheck() {
    if (connection.status !== 'live') return
    setChecking(true)
    setError('')
    try {
      await new TeamMachineClient({ baseUrl: connection.url, token: connection.token, pin: connection.pin }).refreshLocalHealth()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not refresh status')
    } finally {
      setChecking(false)
    }
  }

  // the machine publishes provider status on a slow cycle, so a visible setup step asks for it now
  useEffect(() => {
    if (live) void recheck()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live])

  async function open(provider: ProviderSetupRow, command: string, title: string) {
    if (!machine) return
    setBusyId(provider.id)
    setError('')
    beginOnboardingSession()
    let sessionId: string | undefined
    try {
      const row: SessionRow = {
        ...placeholderSessionRow('', title),
        machine_id: machine.machine_id,
        command: [command],
        cwd: '~',
        scope: 'sign-in',
        harness: 'shell',
        runner: 'shell',
        runner_mode: 'terminal',
        slug: `setup-${provider.id}`,
      }
      sessionId = await commands.spawnSiblingSession(row, { runner: 'shell', cwd: '~' }, '')
      await commands.sendTerminalInput(sessionId, `${command}\r`)
      setTerminal({ providerId: provider.id, sessionId, title })
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not open a terminal for ${provider.label}`)
    } finally {
      endOnboardingSession(sessionId)
      setBusyId(undefined)
    }
  }

  async function close() {
    const current = terminal
    setTerminal(undefined)
    // the status check needs nothing from the stop, which waits for the row to go
    await Promise.all([current && commands.stopSession(current.sessionId).catch(() => {}), recheck()])
  }

  return {
    terminal,
    busyId,
    checking,
    error,
    recheck,
    close,
    install: (provider: ProviderSetupRow) => provider.install_command
      ? open(provider, provider.install_command, `Install ${provider.label}`)
      : Promise.resolve(),
    signIn: (provider: ProviderSetupRow) => open(provider, provider.sign_in_command, `Sign in to ${provider.label}`),
  }
}
