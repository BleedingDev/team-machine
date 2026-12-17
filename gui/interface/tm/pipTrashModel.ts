import type { Insets, Point, Rect, Screen } from './floatingCardGeometry'
import { PULL_MINIMIZE_DISTANCE } from './floatingPipStack'

export const TRASH_PEEK_START_X = -16
export const TRASH_HOLD_MS = 165

// continuous 3D crumple progress reached directly 1:1 by dragging down-left before lock-in
export const TRASH_DRAG_CRUMPLE_MAX = 0.76
// dragging past this progress immediately locks into full wad without waiting on the hold beat
export const TRASH_INSTANT_LOCK_PEEK = 0.96
// releasing while above this crumple progress launches straight into Jolt flight (finishing collapse mid-air)
export const TRASH_QUICK_THROW_MIN_CRUMPLE = 0.30

// smooth finish-collapse duration (ms) when locking into the tight held 3D paper wad
export const TRASH_COLLAPSE_MS = 230

export const TRASH_CAN_W = 124
export const TRASH_CAN_H = 138
export const TRASH_BALL_SIZE = 84

// only the bottom-left ninth of the window reveals the basket. keep a straight
// pull there available for minimizing, even if the finger starts over the basket.
export function trashPeekAmount(screen: Screen, finger: Point, pullX: number, pullY: number): number {
  const depth = Math.min(
    screen.w / 3 - finger.x,
    finger.y - screen.h * 2 / 3,
    TRASH_PEEK_START_X - pullX,
    pullY - PULL_MINIMIZE_DISTANCE,
  )
  return Math.max(0, Math.min(1, depth / 44))
}

export function trashDragCrumple(peek: number): number {
  return Math.pow(peek, 0.84) * TRASH_DRAG_CRUMPLE_MAX
}

/**
 * Bottom-left placement of the 3D wastebasket in screen points.
 */
export function trashCanRect(screen: Screen, dockInsets: Insets): Rect {
  const safeBottom = dockInsets.safeBottom ?? dockInsets.bottom
  return {
    x: dockInsets.left + 20,
    y: Math.max(0, screen.h - safeBottom - TRASH_CAN_H - 18),
    w: TRASH_CAN_W,
    h: TRASH_CAN_H,
  }
}

/**
 * Screen-space target center for the open mouth of the wastebasket.
 */
export function trashCanMouth(can: Rect): { x: number; y: number; rimY: number } {
  return {
    x: can.x + can.w * 0.5,
    y: can.y + can.h * 0.14,
    rimY: can.y + can.h * 0.1,
  }
}
