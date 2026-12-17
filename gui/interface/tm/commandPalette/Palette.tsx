import { style } from 'one'
import * as UI from 'one/ui'
import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { X } from '~/interface/icons/lucide'
import { column, fill, row, scrollY, singleLine, textSize } from '~/interface/layout'

// the keyboard surface the command palette and the folder browser share: a field
// that filters, a list the arrows walk, Enter to run the active row, Escape to close

export type PaletteRow = {
  id: string
  title: string
  ranges?: readonly (readonly [number, number])[]
  detail?: string
  icon: ReactNode
  // a heading shows where the group changes
  group?: string
  trailing?: (active: boolean) => ReactNode
}

export type PaletteKey = {
  key: string
  altKey: boolean
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  preventDefault(): void
}

type PaletteProps = {
  label: string
  testId: string
  placeholder: string
  // the search row's start: an icon, or a control and the folder being filtered
  leading: ReactNode
  query: string
  onQueryChange: (query: string) => void
  rows: readonly PaletteRow[]
  // the active row returns to the top when this changes, as when a new list loads
  listKey?: string
  empty: string
  onRun: (row: PaletteRow, key: { altKey: boolean }) => void
  // keys the caller handles before the list's own; return true to stop there
  onKey?: (event: PaletteKey) => boolean
  hints: readonly string[]
  close: () => void
}

export function Palette({ label, testId, placeholder, leading, query, onQueryChange, rows, listKey = '', empty, onRun, onKey, hints, close }: PaletteProps) {
  const [active, setActive] = useState({ listKey, index: 0 })
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const listId = useId()
  const index = active.listKey === listKey && rows.length ? Math.min(active.index, rows.length - 1) : 0
  const select = (next: number) => setActive({ listKey, index: next })
  const activeOptionId = rows.length ? `${listId}-opt-${index}` : undefined

  useEffect(() => {
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
    const onWindowKeyDown = (event: Event) => {
      const keyEvent = event as unknown as KeyboardEvent
      if (keyEvent.defaultPrevented || keyEvent.key !== 'Escape') return
      keyEvent.preventDefault()
      keyEvent.stopPropagation()
      close()
    }
    window.addEventListener('keydown', onWindowKeyDown, true)
    return () => window.removeEventListener('keydown', onWindowKeyDown, true)
  }, [close])

  useEffect(() => {
    if (!activeOptionId || !listRef.current) return
    const activeEl = listRef.current.querySelector(`[id="${activeOptionId}"]`) as HTMLElement | null
    activeEl?.scrollIntoView?.({ block: 'nearest' })
  }, [activeOptionId])

  const onKeyDown = (event: PaletteKey & { defaultPrevented?: boolean; stopPropagation(): void }) => {
    if (event.defaultPrevented) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
      return
    }
    if (onKey?.(event)) return
    if (!rows.length) {
      if (event.key === 'Tab') {
        event.preventDefault()
        inputRef.current?.focus()
      }
      return
    }
    const last = rows.length - 1
    if (event.key === 'ArrowDown' || (event.ctrlKey && event.key === 'n') || (event.key === 'Tab' && !event.shiftKey)) {
      event.preventDefault()
      select(index === last ? 0 : index + 1)
    } else if (event.key === 'ArrowUp' || (event.ctrlKey && event.key === 'p') || (event.key === 'Tab' && event.shiftKey)) {
      event.preventDefault()
      select(index === 0 ? last : index - 1)
    } else if (event.key === 'PageDown') {
      event.preventDefault()
      select(Math.min(last, index + 8))
    } else if (event.key === 'PageUp') {
      event.preventDefault()
      select(Math.max(0, index - 8))
    } else if (event.key === 'Home') {
      event.preventDefault()
      select(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      select(last)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const hit = rows[index]
      if (hit) onRun(hit, event)
    }
  }

  return (
    <div
      {...backdrop}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      data-testid={testId}
      onKeyDown={onKeyDown}
      onClick={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <div {...sheet}>
        <div {...searchRow}>
          {leading}
          <input
            ref={inputRef}
            {...searchInput}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={activeOptionId}
            placeholder={placeholder}
            value={query}
            onChange={(event) => {
              onQueryChange(event.currentTarget.value)
              select(0)
            }}
            onKeyDown={onKeyDown}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
          />
          <UI.Button {...paletteIconButton} aria-label={`Close ${label.toLowerCase()}`} onClick={() => close()}>
            <X size={15} />
          </UI.Button>
        </div>

        <div ref={listRef} id={listId} {...listWrap} role="listbox" aria-label={label}>
          {rows.length === 0 ? (
            <div {...emptyState}>
              <span {...itemDetail}>{empty}</span>
            </div>
          ) : (
            rows.map((item, flatIndex) => {
              const isActive = flatIndex === index
              return (
                <Fragment key={item.id}>
                  {item.group && item.group !== rows[flatIndex - 1]?.group ? <div {...groupHeading}>{item.group}</div> : null}
                  <div
                    id={`${listId}-opt-${flatIndex}`}
                    {...(isActive ? itemRowActive : itemRow)}
                    role="option"
                    aria-selected={isActive}
                    onPointerMove={() => {
                      if (index !== flatIndex) select(flatIndex)
                    }}
                    onClick={(event) => onRun(item, event)}
                  >
                    <div {...itemLeft}>
                      {item.icon}
                      <div {...itemText}>
                        <span {...itemTitle}>
                          <HighlightedText text={item.title} ranges={item.ranges ?? []} />
                        </span>
                        {item.detail ? <span {...itemDetail}>{item.detail}</span> : null}
                      </div>
                    </div>
                    {item.trailing ? <div {...itemRight}>{item.trailing(isActive)}</div> : null}
                  </div>
                </Fragment>
              )
            })
          )}
        </div>

        <div {...footer}>
          <div {...footerHints}>
            {hints.map((hint) => <span key={hint}>{hint}</span>)}
          </div>
          <span>Esc Close</span>
        </div>
      </div>
    </div>
  )
}

function HighlightedText({ text, ranges }: { text: string; ranges: readonly (readonly [number, number])[] }) {
  if (!ranges.length) return <>{text}</>
  const nodes = []
  let cursor = 0
  for (const [start, end] of ranges) {
    if (start > cursor) nodes.push(<Fragment key={`t-${cursor}`}>{text.slice(cursor, start)}</Fragment>)
    nodes.push(
      <strong key={`m-${start}`} style={{ fontWeight: 700, color: 'var(--color12)' }}>
        {text.slice(start, end)}
      </strong>,
    )
    cursor = end
  }
  if (cursor < text.length) nodes.push(<Fragment key={`t-${cursor}`}>{text.slice(cursor)}</Fragment>)
  return <>{nodes}</>
}

export const paletteKbd = style(textSize[2], {
  paddingInline: 6,
  paddingBlock: 2,
  borderRadius: 5,
  backgroundColor: 'light-dark(rgba(0, 0, 0, 0.05), rgba(255, 255, 255, 0.08))',
  color: 'var(--color10)',
  fontFamily: 'var(--f-mono, monospace)',
  fontSize: 11,
})

export const paletteIconButton = style(row, {
  width: 26,
  height: 26,
  flexShrink: 0,
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: 6,
  borderWidth: 0,
  backgroundColor: { default: 'transparent', hover: 'var(--color3)' },
  color: 'var(--color10)',
})

const backdrop = style({
  position: 'fixed',
  inset: 0,
  zIndex: 1200,
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'center',
  paddingTop: '12vh',
  paddingInline: 16,
  backgroundColor: 'light-dark(rgba(0, 0, 0, 0.24), rgba(0, 0, 0, 0.56))',
  backdropFilter: 'blur(4px)',
})

const sheet = style(column, {
  width: '100%',
  maxWidth: 580,
  maxHeight: '68vh',
  borderRadius: 14,
  overflow: 'hidden',
  backgroundColor: 'light-dark(rgba(252, 252, 253, 0.96), rgba(32, 33, 37, 0.96))',
  boxShadow: '0 24px 64px rgba(0, 0, 0, 0.32)',
})

const searchRow = style(row, {
  height: 52,
  flexShrink: 0,
  alignItems: 'center',
  gap: 10,
  paddingInline: 16,
})

const searchInput = style({
  flex: 1,
  minWidth: 0,
  height: 36,
  borderWidth: 0,
  padding: 0,
  outline: 'none',
  backgroundColor: 'transparent',
  color: 'var(--color12)',
  fontFamily: 'var(--f-family)',
  fontSize: 15,
})

const listWrap = style(scrollY, { maxHeight: '52vh', minHeight: 0, paddingBottom: 8 })
const groupHeading = style(textSize[2], {
  display: 'block',
  fontWeight: '600',
  color: 'var(--color10)',
  paddingInline: 16,
  // every group opens with the same gap, the first one under the field included
  paddingTop: 12,
  paddingBottom: 4,
})

const itemRow = style(row, {
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  minHeight: 38,
  marginInline: 8,
  paddingInline: 8,
  paddingBlock: 6,
  borderRadius: 8,
  backgroundColor: { default: 'transparent', hover: 'light-dark(rgba(0, 0, 0, 0.05), rgba(255, 255, 255, 0.07))' },
})
const itemRowActive = style(itemRow, {
  backgroundColor: { default: 'light-dark(rgba(0, 0, 0, 0.08), rgba(255, 255, 255, 0.12))' },
})

const itemLeft = style(row, fill, { alignItems: 'center', gap: 10, minWidth: 0 })
const itemText = style(column, fill, { minWidth: 0, gap: 1 })
const itemTitle = style(textSize[3], singleLine, { color: 'var(--color12)', fontWeight: '500' })
const itemDetail = style(textSize[2], singleLine, { color: 'var(--color10)' })
const itemRight = style(row, { alignItems: 'center', gap: 6, flexShrink: 0 })

const emptyState = style(column, {
  paddingBlock: 32,
  paddingInline: 16,
  alignItems: 'center',
  justifyContent: 'center',
})

const footer = style(row, {
  height: 36,
  flexShrink: 0,
  alignItems: 'center',
  justifyContent: 'space-between',
  paddingInline: 16,
  backgroundColor: 'light-dark(rgba(0, 0, 0, 0.025), rgba(255, 255, 255, 0.03))',
  color: 'var(--color10)',
  fontSize: 11,
})

const footerHints = style(row, { alignItems: 'center', gap: 16 })
