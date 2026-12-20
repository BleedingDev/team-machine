import { useCallback, useMemo } from 'react'
import type { WidgetDefinition, WidgetOptions, WidgetPlacement, WidgetSize, WidgetSurface } from '~/features/widgets/widgetModel'
import { renderShareMarkdownBlockSync } from '../interactiveMarkdown/registry'
import { useWidgetValues, WidgetInstanceContext, type WidgetFrame, type WidgetValues } from './widgetData'
import { widgetActions } from './widgetLayout'

const NO_OPTIONS: WidgetOptions = {}

// one placed widget: its markdown at the placed size, reading the data it names
export function PlacedWidget({ surface, definition, placement, frame, active, openSession }: {
  definition: WidgetDefinition
  surface: WidgetSurface
  placement: WidgetPlacement
  frame: WidgetFrame
  active: boolean
  openSession?: (id: string) => void
}) {
  const values = useWidgetValues(definition, placement.options ?? NO_OPTIONS, active)
  const setOption = useCallback(
    (name: string, value: string) => widgetActions.setOption(surface, placement.id, name, value),
    [placement.id, surface],
  )
  return (
    <WidgetBody
      definition={definition}
      size={placement.size}
      values={values}
      frame={frame}
      active={active}
      openSession={openSession}
      setOption={setOption}
    />
  )
}

// a widget's markdown drawn from given values, for a placement or a design board
export function WidgetBody({ definition, size, values, frame, active, openSession, setOption }: {
  definition: WidgetDefinition
  size: WidgetSize
  values: WidgetValues
  frame: WidgetFrame
  active: boolean
  openSession?: (id: string) => void
  setOption: (name: string, value: string) => void
}) {
  const source = definition.sources[size] ?? Object.values(definition.sources)[0]!
  const body = useMemo(() => renderShareMarkdownBlockSync(source), [source])
  const instance = useMemo(
    () => ({ ...values, definition, size, active, frame, openSession, setOption }),
    [active, definition, frame, openSession, setOption, size, values],
  )
  if (!Object.keys(values.values).length) return null
  return <WidgetInstanceContext.Provider value={instance}>{body}</WidgetInstanceContext.Provider>
}
