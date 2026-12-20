import { useMemo } from 'react'
import {
  addPlacement,
  DEFAULT_WIDGET_LAYOUTS,
  isWidgetLayouts,
  removePlacement,
  updatePlacement,
  WIDGET_SIZES,
  type WidgetLayouts,
  type WidgetPlacement,
  type WidgetSize,
  type WidgetSurface,
} from '~/features/widgets/widgetModel'
import { BUILTIN_WIDGETS, widgetDefinition } from '~/features/widgets/builtinWidgets'
import { nowMs } from '~/features/tm/now'
import { uiState } from '../uiState'

// where this device places its widgets. the widgets' code is the catalog; this
// is only how to show them.
const widgetLayouts = uiState<WidgetLayouts>('widgetLayouts', DEFAULT_WIDGET_LAYOUTS, isWidgetLayouts)

const useWidgetLayouts = () => widgetLayouts.use()

export function useSurfaceWidgets(surface: WidgetSurface): readonly WidgetPlacement[] {
  const layouts = useWidgetLayouts()
  return useMemo(
    () => layouts[surface].filter((placement) => !!widgetDefinition(placement.widget)),
    [layouts, surface],
  )
}

export const widgetActions = {
  add(surface: WidgetSurface, widget: string, size: WidgetSize) {
    widgetLayouts.set(addPlacement(widgetLayouts.get(), surface, widget, size, nowMs()))
  },
  remove(surface: WidgetSurface, id: string) {
    widgetLayouts.set(removePlacement(widgetLayouts.get(), surface, id))
  },
  resize(surface: WidgetSurface, id: string, size: WidgetSize) {
    widgetLayouts.set(updatePlacement(widgetLayouts.get(), surface, id, (placement) => ({ ...placement, size })))
  },
  setOption(surface: WidgetSurface, id: string, name: string, value: string) {
    widgetLayouts.set(updatePlacement(widgetLayouts.get(), surface, id, (placement) => ({
      ...placement,
      options: { ...placement.options, [name]: value },
    })))
  },
}

export const SIZE_LABEL: Record<WidgetSize, string> = { tiny: 'Tiny', small: 'Small', medium: 'Medium', large: 'Large' }
export const SURFACE_TITLE: Record<WidgetSurface, string> = { dashboard: 'Dashboard', tasks: 'Tasks', code: 'Code' }
export const WIDGET_SURFACES: readonly WidgetSurface[] = ['dashboard', 'tasks', 'code']
export const NO_WIDGETS = 'No widgets. Add some with Edit.'

// the editor's two lists: what sits on the surface, and what can be added to it
export function useWidgetEditor(surface: WidgetSurface) {
  const placements = useSurfaceWidgets(surface)
  return {
    placed: placements.map((placement) => ({ placement, definition: widgetDefinition(placement.widget)! })),
    addable: BUILTIN_WIDGETS.map((definition) => ({
      definition,
      size: WIDGET_SIZES.find((size) => definition.sources[size])!,
    })),
  }
}
