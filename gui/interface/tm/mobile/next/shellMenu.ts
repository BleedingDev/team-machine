import type { SFSymbolName, StackScreenOptions } from 'one'
import { iOS } from 'one/ios'
import type { ComponentProps } from 'react'

// a native SwiftUI menu's rows and their one handler. the shell's bar over the
// tabs is SwiftUI throughout (react touches inside it were cancelled), so the
// home list hands its more menu over as data and the bar draws it.
export type ShellMenu = {
  items: ComponentProps<typeof iOS.Menu>['items']
  onAction: (id: string) => void
}

type HeaderMenu = Extract<ReturnType<NonNullable<StackScreenOptions['unstable_headerRightItems']>>[number], { type: 'menu' }>['menu']

// the same rows as a native header item's menu, for the cover display's side rail
export function shellHeaderMenu({ items, onAction }: ShellMenu): HeaderMenu {
  const convert = (rows: ShellMenu['items']): HeaderMenu['items'] => rows.flatMap((row): HeaderMenu['items'] => {
    if (row.type === 'section') return [{ type: 'submenu' as const, label: row.title ?? '', inline: true, items: convert(row.children) }]
    if (row.type === 'submenu') return [{ type: 'submenu' as const, label: row.title, icon: symbol(row.systemImage), items: convert(row.children) }]
    if (row.type !== 'action') return []
    return [{ type: 'action' as const, label: row.title, description: row.help, icon: symbol(row.systemImage), disabled: row.disabled, onClick: () => onAction(row.id) }]
  })
  return { items: convert(items) }
}

const symbol = (name: SFSymbolName | '' | undefined) => name ? { type: 'sfSymbol' as const, name } : undefined
