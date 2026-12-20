// widgets: markdown blocks that render from data, placed on a surface at a size.
// built-in and extension widgets share this one model.

export type WidgetSize = 'tiny' | 'small' | 'medium' | 'large'
export const WIDGET_SIZES: readonly WidgetSize[] = ['tiny', 'small', 'medium', 'large']

// where a widget can sit: the top of a built-in page, or the Dashboard
export type WidgetSurface = 'dashboard' | 'tasks' | 'code'

export type WidgetOptions = Readonly<Record<string, string>>

export type WidgetPlacement = {
  // the placement, so one widget can sit twice at different sizes
  id: string
  widget: string
  size: WidgetSize
  options?: WidgetOptions
}

export type WidgetLayouts = Readonly<Record<WidgetSurface, readonly WidgetPlacement[]>>

export type WidgetDefinition = {
  scope: string
  id: string
  title: string
  symbol: string
  // the data namespaces its markdown reads, computed once per placement
  data: readonly string[]
  // one markdown source per size it supports
  sources: Partial<Record<WidgetSize, string>>
}

// the values a widget's tags read
export type WidgetTone = 'accent' | 'positive' | 'warning' | 'danger'

export type WidgetChartData = {
  caption: string
  count: number | string
  unit: string
  bins: readonly { x: number; y: number }[]
  // one series per stack, colored by index
  stacks?: readonly { color: number; bins: readonly number[] }[]
  axis?: readonly string[]
  // a window the caption offers as a menu, kept as the placement's option
  range?: { option: string; options: readonly { value: string; label: string; short?: string }[]; selection: string }
}

export type WidgetMetricData = { value: string; label: string; tone?: WidgetTone }

export type WidgetRowData = {
  id: string
  title: string
  trailing?: string
  // a stack color index, drawn as a dot before the title
  color?: number
  // 0 to 1, drawn as a bar under the row
  progress?: number
  // a session id whose slug names the row once it loads
  session?: string
}

export const DEFAULT_WIDGET_LAYOUTS: WidgetLayouts = {
  tasks: [{ id: 'tasks-summary', widget: 'tasks-summary', size: 'medium' }],
  code: [{ id: 'code-commits', widget: 'code-commits', size: 'medium' }],
  dashboard: [
    { id: 'fleet-summary', widget: 'fleet-summary', size: 'medium' },
    { id: 'tasks-summary', widget: 'tasks-summary', size: 'medium' },
    { id: 'code-commits', widget: 'code-commits', size: 'medium' },
  ],
}

export function removePlacement(layouts: WidgetLayouts, surface: WidgetSurface, id: string): WidgetLayouts {
  return { ...layouts, [surface]: layouts[surface].filter((placement) => placement.id !== id) }
}

export function addPlacement(layouts: WidgetLayouts, surface: WidgetSurface, widget: string, size: WidgetSize, now: number): WidgetLayouts {
  const placement: WidgetPlacement = { id: `${widget}:${now.toString(36)}`, widget, size }
  return { ...layouts, [surface]: [...layouts[surface], placement] }
}

export function updatePlacement(
  layouts: WidgetLayouts,
  surface: WidgetSurface,
  id: string,
  change: (placement: WidgetPlacement) => WidgetPlacement,
): WidgetLayouts {
  return { ...layouts, [surface]: layouts[surface].map((placement) => (placement.id === id ? change(placement) : placement)) }
}

export function isWidgetLayouts(value: unknown): value is WidgetLayouts {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (['dashboard', 'tasks', 'code'] as const).every((surface) =>
    Array.isArray(record[surface]) &&
    (record[surface] as unknown[]).every((entry) => {
      const placement = entry as Partial<WidgetPlacement> | null
      return !!placement &&
        typeof placement.id === 'string' &&
        typeof placement.widget === 'string' &&
        WIDGET_SIZES.includes(placement.size as WidgetSize)
    }),
  )
}
