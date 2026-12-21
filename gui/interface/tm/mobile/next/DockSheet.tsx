// web and macOS keep their own tab chrome; only the phone has the dock sheet (DockSheet.native.tsx)
export function DockSheet() {
  return null
}

export const openDockRoute = (_route: string) => false
