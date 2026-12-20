import { createContext, useContext, type ReactNode } from 'react'
import { DECK_SHEET_RADIUS } from './floatingPipStack'
import { PIP_BODY_RADIUS, PipSheetGlass } from './PipCardChrome.native'
import './floating-pip.css'

// the expanded card's face as the deck draws it: its width and the heights of
// its header and body, so a card drawn small elsewhere is the same picture.
export type PipCardFaceGeometry = { width: number; headerH: number; bodyH: number; compact: boolean }

export const PipCardFaceContext = createContext<PipCardFaceGeometry | null>(null)

export function usePipCardFace() {
  const geometry = useContext(PipCardFaceContext)
  if (!geometry) throw new Error('PipCardFace requires FloatingPipProvider')
  return geometry
}

// a still copy of the expanded card's sheet, header and body at the card's own
// size; a caller scales it down whole.
export function PipCardFace({ header, children }: { header: ReactNode; children: ReactNode }) {
  const { width, headerH, bodyH } = usePipCardFace()
  const height = headerH + bodyH
  const sheet = { height, borderRadius: DECK_SHEET_RADIUS, overflow: 'hidden' } as const
  const surface = { top: headerH, height: bodyH, borderRadius: PIP_BODY_RADIUS }
  return (
    <div style={{ position: 'absolute', top: 0, left: 0, width, height, pointerEvents: 'none' }} aria-hidden>
      <div className="tm-pip-sheet" style={sheet}>
        <PipSheetGlass />
      </div>
      <div className="tm-pip-sheet-header" style={{ height: headerH }}>{header}</div>
      <div className="tm-pip-sheet" style={{ ...sheet, zIndex: 2 }}>
        <div className="tm-pip-content-surface" style={surface} />
      </div>
      <div className="tm-pip-clip" style={surface}>
        <div className="tm-pip-content" style={{ width, height: bodyH }}>{children}</div>
      </div>
    </div>
  )
}
