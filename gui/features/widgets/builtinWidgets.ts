import type { WidgetDefinition } from './widgetModel'

// the built-in pages' summaries, written in the same markdown and data any
// extension's widgets use.
export const BUILTIN_WIDGETS: readonly WidgetDefinition[] = [
  {
    id: 'tasks.summary',
    title: 'Tasks',
    symbol: 'checklist',
    data: ['tasks'],
    sources: {
      medium: `<Widget size="medium" title="Tasks" symbol="checklist" to="/tasks">
  <Chart data="tasks.finished" />
  <MetricGrid data="tasks.counts" />
</Widget>`,
    },
  },
  {
    id: 'code.commits',
    title: 'Commits',
    symbol: 'arrow.triangle.branch',
    data: ['code'],
    sources: {
      medium: `<Widget size="medium" title="Commits" symbol="arrow.triangle.branch" to="/code">
  <Chart data="code.commits" />
  <List data="code.repos" />
  <MetricGrid data="code.stats" />
  <List data="code.agents" title="Most active" collapsed />
</Widget>`,
    },
  },
  {
    id: 'fleet.summary',
    title: 'Fleet',
    symbol: 'server.rack',
    data: ['fleet'],
    sources: {
      medium: `<Widget size="medium" title="Fleet" symbol="server.rack" to="/fleet">
  <MetricGrid data="fleet.stats" />
  <List data="fleet.accounts" title="Usage left" />
</Widget>`,
    },
  },
]

export const widgetDefinition = (id: string) => BUILTIN_WIDGETS.find((widget) => widget.id === id)
