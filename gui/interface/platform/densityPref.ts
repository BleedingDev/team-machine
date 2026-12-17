import { overviewRowCssVars } from '../tm/overviewRowMetrics'
import { uiState } from '../tm/uiState'

// how much room rows and lists take. dense is the compact spacing the app first
// shipped with; natural, the default, gives each line more air.
export const DENSITY_OPTIONS = ['natural', 'dense'] as const
export type Density = (typeof DENSITY_OPTIONS)[number]
export const DENSITY_LABEL: Record<Density, string> = { natural: 'Natural', dense: 'Dense' }

const density = uiState<Density>('density', 'natural', (value): value is Density =>
  DENSITY_OPTIONS.some((option) => option === value),
)

export const useDensity = density.use

// styles read the density as root css variables, written before the first render
// (a native app reads its saved value synchronously) and again on each change
export function applyDensity(value: Density) {
  if (typeof document === 'undefined' || !document.documentElement?.style) return
  const rootStyle = document.documentElement.style
  for (const [key, cssValue] of Object.entries(overviewRowCssVars(value))) rootStyle.setProperty(key, cssValue)
}
applyDensity(density.get())

export const setDensity = density.set
