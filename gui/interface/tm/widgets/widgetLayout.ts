import { useEffect, useMemo } from 'react'
import {
  addPlacement,
  DEFAULT_WIDGET_LAYOUTS,
  isWidgetLayouts,
  placeNewWidgets,
  removePlacement,
  updatePlacement,
  WIDGET_SIZES,
  type WidgetLayouts,
  type WidgetPlacement,
  type WidgetSize,
  type WidgetSurface,
} from '~/features/widgets/widgetModel'
import { useQuery } from '~/features/tm/zeroClient'
import { useFixtureRows } from '~/features/tm/conformanceScenarioContext'
import { machineConfigCatalogs, machineConfigCatalogGlobals } from '~/features/tm/data/machineConfigCatalog/queries'
import type { WidgetDefinition } from '~/features/widgets/widgetModel'
import { nowMs } from '~/features/tm/now'
import { uiState } from '../uiState'

const widgetLayouts = uiState<WidgetLayouts>('widgetLayouts.v2', DEFAULT_WIDGET_LAYOUTS, isWidgetLayouts)

const legacy: Record<string, string> = { 'tasks.summary': 'tasks-summary', 'code.commits': 'code-commits' }

const useWidgetLayouts = () => widgetLayouts.use()
// widgets this device already placed on its own, so one the person removes stays removed
const placedWidgets = uiState<string[]>('widgetsPlaced', [], (stored): stored is string[] => Array.isArray(stored) && stored.every((id) => typeof id === 'string'))

function useWidgets(surface: WidgetSurface, editing = false) {
  const layouts = useWidgetLayouts()
  const projects = editing || layouts[surface].some(placement => placement.widget.includes(':'))
  const [rows] = useQuery(projects ? machineConfigCatalogs : machineConfigCatalogGlobals)
  const catalogs = useFixtureRows()?.machineConfigCatalogs ?? rows
  return useMemo(() => {
    const catalog = new Map<string, WidgetDefinition>()
    for (const row of catalogs ?? []) {
      for (const widget of row.plugin_catalog ?? []) {
        const id = widget.scope === 'global' ? widget.id : `${widget.scope}:${widget.id}`
        if (!catalog.has(id)) catalog.set(id, widget)
      }
    }
    const placed = layouts[surface].flatMap(placement => {
      const definition = catalog.get(legacy[placement.widget] ?? placement.widget)
      return definition ? [{ placement, definition }] : []
    })
    return { catalog, placed }
  }, [layouts, catalogs, surface])
}

// a widget that names a surface lands there the first time this device's catalog shows it
function usePlaceNewWidgets(catalog: ReadonlyMap<string, WidgetDefinition>) {
  useEffect(() => {
    const next = placeNewWidgets(widgetLayouts.get(), placedWidgets.get(), catalog, nowMs())
    if (!next) return
    widgetLayouts.set(next.layouts)
    placedWidgets.set(next.seen)
  }, [catalog])
}

export function useSurfaceWidgets(surface: WidgetSurface) {
  const { catalog, placed } = useWidgets(surface)
  usePlaceNewWidgets(catalog)
  return placed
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
export const NO_WIDGETS = 'No widgets. Add some with Edit.'

// the editor's two lists: what sits on the surface, and what can be added to it
export function useWidgetEditor(surface: WidgetSurface, open = true) {
  const { placed, catalog } = useWidgets(surface, open)
  const order = Object.values(legacy)
  const rank = (id: string) => order.includes(id) ? order.indexOf(id) : order.length
  return {
    placed,
    addable: [...catalog].sort(([a], [b]) => rank(a) - rank(b)).map(([id, definition]) => ({
      id,
      definition,
      size: WIDGET_SIZES.find((size) => definition.sources[size])!,
    })),
  }
}
