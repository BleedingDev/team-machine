import { createContext, useContext, useMemo } from 'react'
import { useQuery } from '~/features/tm/zeroClient'
import { widgetData } from '~/features/tm/data/machine/queries'
import type { WidgetDefinition, WidgetChartData, WidgetMetricData, WidgetOptions, WidgetRowData, WidgetSize } from '~/features/widgets/widgetModel'
import { publishedValues, widgetFreshness, type WidgetFreshness } from '~/features/widgets/widgetDisplay'
import { useConformanceScenario } from '~/features/tm/conformanceScenarioContext'
import { useTeamMachineBoardMetaRows, useTeamMachineConnected, useTeamMachineConnectionValue, useTeamMachineMachineRows } from '~/features/tm/store'
import { accountLabel, STATUS, usage, useAccounts } from '~/features/dashboard/dashboardModel'
import { finishedOverview } from '~/features/tasks/taskView'
import { useTasksByStatus } from '~/features/tasks/useTasks'
import { nowMs } from '~/features/tm/now'
import { groupCodeRepositories, useCodeRepository, useCodeSource, useRepoGitOverview } from '../codeState'
import { stackedPaceSummary, type PaceSeries, type PaceWindow } from '../codePace'
import { clockTime, hourLabel } from '../textUtils'
import { useNowTick } from '../useNowTick'
import { useTaskCounts } from '../useTaskCounts'
import { useFleetMachineSessions } from '../fleetSessions'
import { overviewMachines } from '../overviewModel'

// how a surface draws a widget: on the page's ground under its title, in an
// inset card, or titled with its own heading (Dashboard and shares)
export type WidgetFrame = 'ground' | 'card' | 'titled'

export type WidgetValues = {
  values: Readonly<Record<string, unknown>>
  // how current published values are; client-provided widgets have none
  freshness?: WidgetFreshness
  // the preview stands in until the first publish
  redacted: boolean
  // the machine whose collector published, where its actions run
  publisher?: string
}

// one placed widget: the values its tags read, and its options to change
export type WidgetInstance = WidgetValues & {
  definition: WidgetDefinition
  size: WidgetSize
  active: boolean
  frame: WidgetFrame
  // the page's own way to open a session a row names
  openSession?: (id: string) => void
  setOption: (name: string, value: string) => void
}

export const WidgetInstanceContext = createContext<WidgetInstance | null>(null)

export function useWidgetValue<T>(key: string | undefined): T | undefined {
  const instance = useContext(WidgetInstanceContext)
  return key ? (instance?.values[key] as T | undefined) : undefined
}

export const useWidgetInstance = () => useContext(WidgetInstanceContext)

// a namespace's values for one placement, read from what the app already syncs
type Provider = (options: WidgetOptions, active: boolean) => Record<string, unknown>

function useTasksData() {
  const done = useTasksByStatus('done').rows
  const counts = useTaskCounts()
  return useMemo(() => {
    const now = nowMs()
    const overview = finishedOverview(done, now)
    const finished: WidgetChartData = {
      caption: overview.caption,
      count: overview.finishedLabel,
      unit: overview.unit,
      bins: overview.bins,
      axis: chartAxis(overview.start, now, true),
    }
    const metrics: WidgetMetricData[] = [
      { value: counts ? String(counts.in_progress) : '–', label: 'In progress', tone: counts?.in_progress ? 'accent' : undefined },
      { value: counts ? String(counts.blocked) : '–', label: 'Blocked', tone: counts?.blocked ? 'warning' : undefined },
      { value: counts ? String(counts.open) : '–', label: 'Waiting' },
    ]
    return { 'tasks.finished': finished, 'tasks.counts': metrics }
  }, [counts, done])
}

const PACE_WINDOWS = [
  { value: 'hour', label: 'the last hour', short: '1h' },
  { value: 'day', label: '24 hours', short: '24h' },
]
const COMMIT_LIMIT = 30
const rate = (value: number) => (value >= 10 ? String(Math.round(value)) : value.toFixed(1))
const commitsLabel = (count: number) => `${count} ${count === 1 ? 'commit' : 'commits'}`

function useCodeData(options: WidgetOptions, active: boolean) {
  const connection = useTeamMachineConnectionValue()
  const meta = useTeamMachineBoardMetaRows(active)
  const scenario = useConformanceScenario()
  const fixtureNow = scenario?.drive?.catalogId === 'X02' ? scenario.nowMs : undefined
  const repositoryId = useCodeRepository() || undefined
  const sourceId = useCodeSource() || undefined
  const repositories = useMemo(
    () => groupCodeRepositories(meta.projectRows, meta.worktreeRows, meta.machineRows),
    [meta.projectRows, meta.worktreeRows, meta.machineRows],
  )
  // the repository the Code page has picked leads, as it does on the page
  const repository = repositories.find((row) => row.id === repositoryId) ?? repositories[0]
  const primary = repository?.copies.find((row) => row.worktree_id === sourceId) ?? repository?.copies[0]
  const git = useRepoGitOverview({
    repository,
    primary,
    active,
    warm: true,
    fixtureNowMs: fixtureNow,
    connection,
    limit: COMMIT_LIMIT,
  })
  const tick = useNowTick(60_000, active)
  const at = fixtureNow ?? tick
  const window: PaceWindow = options.window === 'hour' ? 'hour' : 'day'
  const overview = git.overview
  const rows = git.rows
  return useMemo(() => {
    const own = repository && (overview?.pace?.length || overview?.remote)
      ? [{ id: repository.id, name: repository.name, points: overview.pace ?? [] }]
      : []
    const freshest = new Map<string, NonNullable<typeof rows>[number]>()
    for (const row of rows ?? []) {
      const seen = freshest.get(row.repo_id)
      if (!seen || row.checked_at_ms > seen.checked_at_ms) freshest.set(row.repo_id, row)
    }
    const all = repositories.flatMap((entry) => {
      const row = freshest.get(entry.id)
      return row ? [{ id: entry.id, name: entry.name, points: row.pace ?? [] }] : []
    })
    const series: PaceSeries[] = fixtureNow !== undefined
      ? own
      : own.length && !all.some((entry) => entry.id === own[0].id) ? [...all, ...own] : all
    if (!series.length) return {}
    const pace = stackedPaceSummary(series, window, at)
    const stacked = series.length > 1
    const commits: WidgetChartData = {
      caption: 'Commits in',
      count: pace.commits,
      unit: pace.commits === 1 ? 'commit' : 'commits',
      bins: pace.bins,
      stacks: stacked ? pace.series.map((entry) => ({ color: entry.index, bins: entry.bins })) : undefined,
      axis: chartAxis(pace.start, at, window === 'day'),
      range: { option: 'window', options: PACE_WINDOWS, selection: window },
    }
    const repos: WidgetRowData[] = stacked
      ? pace.series
        .filter((entry) => entry.commits > 0)
        .sort((a, b) => b.commits - a.commits)
        .map((entry) => ({ id: entry.id, title: entry.name, trailing: commitsLabel(entry.commits), color: entry.index }))
      : []
    const stats: WidgetMetricData[] = [
      { value: String(pace.sessions), label: pace.sessions === 1 ? 'Agent' : 'Agents' },
      { value: rate(pace.perHour), label: 'Per hour' },
      {
        value: pace.busiest ? (window === 'day' ? hourLabel(pace.busiest.at) : clockTime(pace.busiest.at)) : '–',
        label: window === 'day' ? 'Busiest hour' : 'Busiest',
      },
    ]
    const top = pace.agents[0]?.commits ?? 0
    const agents: WidgetRowData[] = pace.agents.slice(0, 5).map((agent) => ({
      id: agent.session,
      title: agent.session,
      session: agent.session,
      trailing: commitsLabel(agent.commits),
      progress: top ? agent.commits / top : 0,
    }))
    return { 'code.commits': commits, 'code.repos': repos, 'code.stats': stats, 'code.agents': agents }
  }, [at, fixtureNow, overview, repositories, repository, rows, window])
}

const ACCOUNT_LIMIT = 6

function useFleetData(_options: WidgetOptions, active: boolean) {
  const sessions = useFleetMachineSessions(active)
  const machineRows = useTeamMachineMachineRows(active)
  const { groups } = useAccounts(active)
  return useMemo(() => {
    const machines = overviewMachines(sessions, machineRows ?? [])
    const accounts = groups.flatMap((group) => group.accounts)
    if (!machines.length && !accounts.length) return {}
    const online = machines.filter((machine) => machine.online)
    const loads = online.flatMap((machine) => (machine.cpuIdlePercent == null ? [] : [100 - machine.cpuIdlePercent]))
    const load = loads.length ? loads.reduce((total, value) => total + value, 0) / loads.length : null
    const usable = accounts.filter((account) => STATUS[account.status]?.usable).length
    const stats: WidgetMetricData[] = [
      { value: `${online.length}/${machines.length}`, label: 'Online', tone: online.length < machines.length ? 'warning' : undefined },
      { value: load == null ? '–' : `${Math.round(load)}%`, label: 'Avg CPU', tone: load != null && load >= 85 ? 'danger' : undefined },
      { value: `${usable}/${accounts.length}`, label: 'Accounts', tone: accounts.length && !usable ? 'danger' : undefined },
    ]
    const usageRows: WidgetRowData[] = accounts.flatMap((account) => {
      const quota = usage(account)
      if (!quota) return []
      return [{ id: `${account.provider}:${account.account}`, title: accountLabel(account), trailing: `${Math.round(quota.left)}%`, progress: quota.left / 100 }]
    })
    return { 'fleet.stats': stats, 'fleet.accounts': usageRows.slice(0, ACCOUNT_LIMIT) }
  }, [groups, machineRows, sessions])
}

const PROVIDERS: Readonly<Record<string, Provider>> = {
  tasks: useTasksData,
  code: useCodeData,
  fleet: useFleetData,
}

// a widget's namespaces are fixed by its definition, so the hook calls stay in one order
export function useWidgetValues(definition: WidgetDefinition, options: WidgetOptions, active: boolean): WidgetValues {
  const providers = definition.data.flatMap(namespace => Object.hasOwn(PROVIDERS, namespace) ? [PROVIDERS[namespace]!] : [])
  const parts = providers.map(useProvider => useProvider(options, active))
  const published = providers.length < definition.data.length
  const id = definition.scope === 'global' ? 'global:' + definition.id : definition.id
  const [row, result] = useQuery(widgetData, { id }, { enabled: active && published })
  const connected = useTeamMachineConnected()
  const machine = useTeamMachineMachineRows(active && published)?.find((entry) => entry.machine_id === row?.machine_id)
  const now = useNowTick(60_000, active && published)
  return useMemo(() => {
    const own = row?.values ?? (published ? definition.preview : undefined)
    const values = Object.assign(own ? publishedValues(own, definition, options, now, { hour: hourLabel }) : {}, ...parts) as Record<string, unknown>
    if (!published) return { values, redacted: false }
    // until the first run, the preview holds the widget's box with its figures redacted
    const freshness = row || result.type === 'complete'
      ? widgetFreshness({ row, definition, connected, now, machine: { label: machine?.label || row?.machine_id || 'its machine', online: machine?.online ?? false }, clock: clockTime })
      : undefined
    return { values, freshness, redacted: !row, publisher: row?.machine_id }
  }, [row, result.type, published, definition, options, now, connected, machine?.label, machine?.online, ...parts])
}

export function chartAxis(start: number, now: number, hourly: boolean): string[] {
  const label = hourly ? hourLabel : clockTime
  return [label(start), label(start + (now - start) / 2), 'Now']
}
