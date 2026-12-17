import { style } from 'one'
import * as UI from 'one/ui'
import type { ReactNode } from 'react'
import type { WorkspaceEntry } from '~/features/workspace/workspaceFiles'
import { ArrowLeft, ChevronRight, FileText, Folder, Image as ImageIcon } from '~/interface/icons/lucide'
import { clamp, column, fill, row, singleLine, textSize } from '~/interface/layout'
import { ink } from '~/interface/ink'
import { SIDEBAR_ROW_INSET, SIDEBAR_ROW_PADDING, SIDEBAR_ROW_RADIUS, SIDEBAR_TEXT_INSET } from '~/interface/tm/sidebarParts'
import { SIDEBAR_SELECTED_BACKGROUND } from '~/interface/tm/workspace/appearance'
import type { Read } from './codeState'
import { formatByteCount } from './overviewModel'

// the Code tab's list rows and folder listing, shared with the folder browser.

export type Tone = 'muted' | 'danger'

const pressableRow = style(row, {
  marginLeft: SIDEBAR_ROW_INSET,
  marginRight: SIDEBAR_ROW_INSET,
  paddingLeft: SIDEBAR_ROW_PADDING,
  paddingRight: SIDEBAR_ROW_PADDING,
  paddingTop: 5,
  paddingBottom: 5,
  minHeight: 34,
  borderRadius: SIDEBAR_ROW_RADIUS,
  alignItems: 'center',
  gap: 'var(--c-space-2)',
  backgroundColor: {
    default: 'transparent',
    hover: ink.hover,
    active: ink.pressed,
  },
})
const selectedRow = style(pressableRow, {
  backgroundColor: {
    default: SIDEBAR_SELECTED_BACKGROUND,
    hover: SIDEBAR_SELECTED_BACKGROUND,
    active: SIDEBAR_SELECTED_BACKGROUND,
  },
})
export const codeDetailSubtitle = style(textSize[2], singleLine, { color: 'var(--color10)' })
const pressRowLabel = style(textSize[3], clamp, { fontWeight: '500' })
const singleLinePressRowLabel = style(textSize[3], singleLine, { fontWeight: '500' })
const pressRowColumn = style(column, fill, { minWidth: 0 })
const selectedPressRowLabel = style(pressRowLabel, { color: ink.label })
const selectedSingleLinePressRowLabel = style(singleLinePressRowLabel, { color: ink.label })
const selectedCodeDetailSubtitle = style(codeDetailSubtitle, { color: ink.secondary })
const statusLineText = style(textSize[3], {
  paddingTop: 'var(--c-space-3)',
  paddingBottom: 'var(--c-space-3)',
  paddingLeft: SIDEBAR_TEXT_INSET,
  paddingRight: SIDEBAR_TEXT_INSET,
})

export function PressRow({
  label,
  detail,
  icon,
  trailing,
  selected = false,
  onPress,
  lines = 1,
}: {
  label: string
  detail?: string
  icon?: ReactNode
  trailing?: ReactNode
  selected?: boolean
  onPress: () => void
  lines?: number
}) {
  return (
    <UI.Button
      {...(selected ? selectedRow : pressableRow)}
      data-code-row=""
      aria-label={detail ? `${label}, ${detail}` : label}
      aria-pressed={selected}
      onClick={onPress}
    >
      {icon}
      <div {...pressRowColumn}>
        <span
          {...(lines === 1
            ? (selected ? selectedSingleLinePressRowLabel : singleLinePressRowLabel)
            : (selected ? selectedPressRowLabel : pressRowLabel))}
          style={lines === 1 ? undefined : { WebkitLineClamp: lines }}
        >
          {label}
        </span>
        {detail ? (
          <span {...(selected ? selectedCodeDetailSubtitle : codeDetailSubtitle)}>
            {detail}
          </span>
        ) : null}
      </div>
      {trailing}
    </UI.Button>
  )
}

export function StatusLine({ text, tone = 'muted' }: { text: string; tone?: Tone }) {
  return (
    <span
      {...statusLineText}
      style={{ color: tone === 'danger' ? 'var(--red10)' : 'var(--color10)' }}
    >
      {text}
    </span>
  )
}

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'heic'])
const isImageName = (name: string) => IMAGE_EXT.has(name.split('.').pop()?.toLowerCase() ?? '')

function entryIcon(entry: WorkspaceEntry) {
  if (entry.dir) return <Folder size={16} color="color11" />
  return isImageName(entry.name) ? <ImageIcon size={16} color="color11" /> : <FileText size={16} color="color11" />
}

// one folder's listing under its Up row: folders first, a file with its size.
export function FolderRows({ up, read, empty, selectedName, onEntry }: {
  up?: { label: string; onPress: () => void }
  read: Read<readonly WorkspaceEntry[]>
  empty: string
  selectedName?: string
  onEntry: (entry: WorkspaceEntry) => void
}) {
  const upRow = up ? <PressRow label={up.label} detail="Up" icon={<ArrowLeft size={16} color="color11" />} onPress={up.onPress} /> : null
  if (read.status !== 'ready') {
    return (
      <>
        {upRow}
        {read.status === 'loading' ? <StatusLine text="Loading…" /> : <StatusLine text={read.message} tone="danger" />}
      </>
    )
  }
  const entries = read.value.slice().sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name))
  return (
    <>
      {upRow}
      {entries.length === 0 ? <StatusLine text={empty} /> : null}
      {entries.map((entry) => (
        <PressRow
          key={entry.name}
          label={entry.name}
          detail={entry.dir ? undefined : formatByteCount(entry.size) || undefined}
          icon={entryIcon(entry)}
          trailing={entry.dir ? <ChevronRight size={16} color="color10" /> : undefined}
          selected={!entry.dir && selectedName === entry.name}
          onPress={() => onEntry(entry)}
        />
      ))}
    </>
  )
}
