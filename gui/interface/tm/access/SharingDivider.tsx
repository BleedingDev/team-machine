import { style } from 'one'
import { fill, row, textSize } from '~/interface/layout'

const divider = style(row, { alignItems: 'center', gap: 10, paddingBlock: 6 })
const rule = style(fill, { height: 1, backgroundColor: 'var(--color6)' })
const label = style(textSize[3], { fontSize: 13, color: 'var(--color10)' })

export function SharingDivider({ text }: { text: string }) {
  return <div {...divider}><div {...rule} /><span {...label}>{text}</span><div {...rule} /></div>
}
