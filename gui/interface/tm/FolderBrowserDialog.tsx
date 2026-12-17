import * as UI from 'one/ui'
import { useState } from 'react'
import { ArrowLeft, Check, ChevronRight, Folder, GitBranch } from '~/interface/icons/lucide'
import { filterFuzzy } from './commandPalette/fuzzy'
import { Palette, paletteIconButton, type PaletteRow } from './commandPalette/Palette'
import { appleKeyboard } from './desktopCommands'
import { useFolderBrowser, type FolderBrowserProps } from './folderBrowserState'

// the shared browser is the command palette over one folder: typing filters it, Enter
// opens a folder, Backspace on an empty field goes up, ⌘Enter or the Choose row picks it,
// and a typed ~/ or / path opens there
export function FolderBrowserDialog({ machineId, initialPath, onChoose, onCancel }: FolderBrowserProps) {
  const browser = useFolderBrowser(machineId, initialPath)
  const [query, setQuery] = useState('')
  const typed = query.trim()
  const typedPath = typed.startsWith('/') || typed.startsWith('~')
  const listed = browser.entries.status === 'ready' ? browser.entries.value : []
  const matches = typedPath ? [] : filterFuzzy(listed, query, { text: (entry) => entry.name })
  const mod = appleKeyboard() ? '⌘' : 'Ctrl+'

  const choose = () => {
    if (browser.chosen) onChoose(browser.chosen)
  }
  const goTo = () => {
    const outside = browser.goTo(typed)
    setQuery('')
    if (outside) onChoose(outside)
  }
  const open = (name: string) => {
    browser.open(name)
    setQuery('')
  }

  const rows: PaletteRow[] = [
    ...(typedPath ? [{ id: 'go', title: `Go to ${typed}`, icon: <Folder size={15} color="color10" /> }] : []),
    ...matches.map(({ item, ranges }): PaletteRow => ({
      id: `folder:${item.name}`,
      title: item.name,
      ranges,
      detail: item.branch,
      icon: item.branch ? <GitBranch size={15} color="color10" /> : <Folder size={15} color="color10" />,
      trailing: () => <ChevronRight size={14} color="color9" />,
    })),
    ...(browser.chosen && !typedPath ? [{
      id: 'choose',
      title: `Choose ${browser.title}`,
      detail: browser.path,
      icon: <Check size={15} color="color10" />,
    }] : []),
  ]

  return (
    <Palette
      label="Choose a folder"
      testId="folder-browser"
      placeholder={browser.path === '~' ? 'Filter folders or type a path' : `Filter ${browser.title}`}
      leading={browser.up ? (
        <UI.Button {...paletteIconButton} aria-label={`Up to ${browser.up.label}`} onClick={browser.up.onPress}>
          <ArrowLeft size={15} />
        </UI.Button>
      ) : <Folder size={16} color="color10" />}
      query={query}
      onQueryChange={setQuery}
      rows={rows}
      listKey={browser.path}
      empty={browser.entries.status === 'loading' ? 'Loading…' : browser.entries.status === 'error' ? browser.entries.message : query ? `No folders match “${query}”` : 'No folders'}
      onRun={(row) => {
        if (row.id === 'go') goTo()
        else if (row.id === 'choose') choose()
        else open(row.title)
      }}
      onKey={(event) => {
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault()
          if (typedPath) goTo()
          else choose()
          return true
        }
        if (event.key === 'Backspace' && !query && browser.up) {
          event.preventDefault()
          browser.up.onPress()
          return true
        }
        return false
      }}
      hints={['↑↓ Navigate', '↵ Open', '⌫ Up', `${mod}↵ Choose`]}
      close={onCancel}
    />
  )
}
