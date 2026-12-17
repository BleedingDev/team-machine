import { IS_MOBILE, IS_WEB } from '~/features/tm/platform'
import type { Density } from '../platform/densityPref'

// rows take their look from the touch style condition (one.config.ts); the list
// virtualizes by row height, so it reads the same device fact once, as a number
export const OVERVIEW_TOUCH_ROWS = IS_MOBILE || (IS_WEB && typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches)

export const RETRO_ROW_HEIGHT = 76

// each row kind's height for a density. dense is the compact source list (a 13 point
// title over an 11 point line, as a Mac draws two lines; a touch screen keeps a full
// tap target); natural gives every line more air. titles size with the row.
export type OverviewRowSizes = {
  card: number
  child: number
  nested: number
  titleSize: number
  titleLine: number
}
const ROW_SIZES: Record<'pointer' | 'touch', Record<Density, OverviewRowSizes>> = {
  pointer: {
    dense: { card: 38, child: 28, nested: 28, titleSize: 13, titleLine: 16 },
    natural: { card: 48, child: 34, nested: 34, titleSize: 14, titleLine: 18 },
  },
  touch: {
    dense: { card: 44, child: 40, nested: 36, titleSize: 15, titleLine: 19 },
    natural: { card: 54, child: 46, nested: 42, titleSize: 16, titleLine: 21 },
  },
}
const DEVICE_SIZES = ROW_SIZES[OVERVIEW_TOUCH_ROWS ? 'touch' : 'pointer']
const retroSizes = (sizes: OverviewRowSizes) => ({ ...sizes, card: RETRO_ROW_HEIGHT, child: RETRO_ROW_HEIGHT, nested: RETRO_ROW_HEIGHT })
const RETRO_SIZES: Record<Density, OverviewRowSizes> = { natural: retroSizes(DEVICE_SIZES.natural), dense: retroSizes(DEVICE_SIZES.dense) }

export function overviewRowSizes(density: Density, retro = false): OverviewRowSizes {
  return (retro ? RETRO_SIZES : DEVICE_SIZES)[density]
}

// the same sizes as css variables, so row styles follow the density without re-rendering
export function overviewRowCssVars(density: Density): Record<string, string> {
  const sizes = overviewRowSizes(density)
  return {
    '--density-row': `${sizes.card}px`,
    '--density-child-row': `${sizes.child}px`,
    '--density-nested-row': `${sizes.nested}px`,
    '--density-title-size': `${sizes.titleSize}px`,
    '--density-title-line': `${sizes.titleLine}px`,
  }
}

export const OVERVIEW_GROUP_SEPARATOR_HEIGHT = 32
// extra breathing room between project groups in the mobile chats list
export const OVERVIEW_GROUP_GAP = IS_MOBILE ? 15 : 0
// the folder name sits low in its row, with this much more air above it
// a lane's next open seat: one quiet 30pt line under its lead
export const OVERVIEW_SLOT_ROW_HEIGHT = 30

// a source list row is inset 10pt to match macOS NSTableView's rounded selection pill,
// the sidebar tab strip, and the search bar, and pads its text evenly on both sides;
// a parent's chevron follows its title, so no column is held for it
export const POINTER_ROW_INSET = 10
export const POINTER_ROW_PADDING = 8
export const DESKTOP_OUTLINE_INDENT = 12
export const CHILD_TITLE_GAP = 4
export const DESKTOP_ROW_TITLE_INSET = POINTER_ROW_INSET + POINTER_ROW_PADDING

export function pointerOutlineGutter(depth: number) {
  return POINTER_ROW_PADDING + Math.min(depth, 4) * DESKTOP_OUTLINE_INDENT - CHILD_TITLE_GAP
}
