import { style } from 'one'
import type { ReactNode } from 'react'
import { column, textSize } from '~/interface/layout'

export type EmptyArt = 'chats' | 'feed' | 'search' | 'code'

// a quiet scene, a title and one line, centred in whatever frame holds them
export function EmptyState({ art, title, message }: { art: EmptyArt; title: string; message?: string }) {
  return (
    <div {...stack}>
      <svg width={120} height={88} viewBox="0 0 120 88" fill="none" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {SCENES[art]}
      </svg>
      <span {...titleText}>{title}</span>
      {message ? <span {...messageText}>{message}</span> : null}
    </div>
  )
}

const LINE = 'var(--color8)'
const SOFT = 'var(--color3)'
const PAPER = 'var(--color2)'
const INK = 'var(--color9)'
const SPARK = 'var(--accent9)'

function Spark({ x, y, r = 4 }: { x: number; y: number; r?: number }) {
  const k = r * 0.28
  return <path d={`M${x} ${y - r}Q${x + k} ${y - k} ${x + r} ${y}Q${x + k} ${y + k} ${x} ${y + r}Q${x - k} ${y + k} ${x - r} ${y}Q${x - k} ${y - k} ${x} ${y - r}Z`} fill={SPARK} />
}

const SCENES: Record<EmptyArt, ReactNode> = {
  // two speech bubbles, the nearer one typing
  chats: (
    <>
      <path d="M50 12h44a12 12 0 0 1 12 12v14a12 12 0 0 1-12 12h-2l1 9-10-9H50a12 12 0 0 1-12-12V24a12 12 0 0 1 12-12Z" fill={SOFT} stroke={LINE} />
      <path d="M26 34h40a12 12 0 0 1 12 12v12a12 12 0 0 1-12 12H38l-11 9 2-9h-3a12 12 0 0 1-12-12V46a12 12 0 0 1 12-12Z" fill={PAPER} stroke={LINE} />
      <circle cx={34} cy={52} r={3} fill={INK} />
      <circle cx={46} cy={52} r={3} fill={INK} />
      <circle cx={58} cy={52} r={3} fill={INK} />
      <Spark x={22} y={18} />
      <Spark x={104} y={66} r={3} />
    </>
  ),
  // a small stack of shared cards, the top one a picture
  feed: (
    <>
      <rect x={34} y={10} width={56} height={44} rx={8} fill={SOFT} stroke={LINE} transform="rotate(-8 62 32)" />
      <rect x={30} y={22} width={60} height={56} rx={9} fill={PAPER} stroke={LINE} />
      <rect x={37} y={29} width={46} height={28} rx={5} fill={SOFT} />
      <path d="m40 54 11-12 8 8 6-5 15 9" stroke={INK} />
      <circle cx={72} cy={37} r={3.5} fill={SPARK} />
      <path d="M38 66h30M38 71h18" stroke={LINE} />
      <Spark x={100} y={20} />
    </>
  ),
  // a page of lines under a lens
  search: (
    <>
      <rect x={22} y={12} width={56} height={64} rx={9} fill={PAPER} stroke={LINE} />
      <path d="M32 26h30M32 35h36M32 44h22M32 53h28" stroke={LINE} />
      <circle cx={76} cy={52} r={16} fill={SOFT} stroke={INK} strokeWidth={2.5} />
      <path d="m88 64 12 12" stroke={INK} strokeWidth={4} />
      <Spark x={98} y={22} />
    </>
  ),
  // an editor window with a few lines of code
  code: (
    <>
      <rect x={16} y={14} width={88} height={62} rx={9} fill={PAPER} stroke={LINE} />
      <path d="M16 27h88" stroke={LINE} />
      <circle cx={25} cy={20.5} r={1.8} fill={LINE} />
      <circle cx={32} cy={20.5} r={1.8} fill={LINE} />
      <circle cx={39} cy={20.5} r={1.8} fill={LINE} />
      <path d="m30 40-6 6 6 6M44 52l8-14" stroke={INK} strokeWidth={2} />
      <path d="M60 40h28M60 48h18M28 62h44" stroke={LINE} />
      <rect x={82} y={58} width={10} height={6} rx={2} fill={SPARK} />
    </>
  ),
}

const stack = style(column, {
  alignItems: 'center',
  gap: 'var(--c-space-2)',
  maxWidth: 300,
})
const titleText = style(textSize[4], { fontWeight: '600', color: 'var(--color12)', textAlign: 'center', marginTop: 'var(--c-space-2)' })
const messageText = style(textSize[3], { color: 'var(--color10)', textAlign: 'center' })
