import { useMemo } from 'react'
import { widgetDefinition } from '~/features/widgets/builtinWidgets'
import type { WidgetOptions, WidgetPlacement, WidgetSurface } from '~/features/widgets/widgetModel'
import { renderShareMarkdownBlockSync } from '../interactiveMarkdown/registry'
import { useWidgetValues, WidgetInstanceContext, type WidgetFrame } from './widgetData'
import { widgetActions } from './widgetLayout'

const NO_OPTIONS: WidgetOptions = {}

// one placed widget: its markdown at the placed size, reading the data it names
export function PlacedWidget({ surface, placement, frame, active, openSession }: {
  surface: WidgetSurface
  placement: WidgetPlacement
  frame: WidgetFrame
  active: boolean
  openSession?: (id: string) => void
}) {
  const definition = widgetDefinition(placement.widget)!
  const values = useWidgetValues(definition.data, placement.options ?? NO_OPTIONS, active)
  const source = definition.sources[placement.size] ?? Object.values(definition.sources)[0]!
  const body = useMemo(() => renderShareMarkdownBlockSync(source), [source])
  const instance = useMemo(() => ({
    values,
    active,
    frame,
    openSession,
    setOption: (name: string, value: string) => widgetActions.setOption(surface, placement.id, name, value),
  }), [active, frame, openSession, placement.id, surface, values])
  if (!Object.keys(values).length) return null
  return <WidgetInstanceContext.Provider value={instance}>{body}</WidgetInstanceContext.Provider>
}
