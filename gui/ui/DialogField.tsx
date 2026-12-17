import type { ReactNode } from 'react'
import '../interface/tm/dialog.css'

// the shell every dialog input rides in: its fill and focus fill live here and
// the input inside stays transparent.
export function DialogField({ children }: { children: ReactNode }) {
  return <div className="tm-dialog-field">{children}</div>
}
