import { style } from 'one'
import { column } from '~/interface/layout'
import type { GlassProps } from './Glass.types'

const surface = style(column, {
  position: 'relative',
  overflow: 'hidden',
  backdropFilter: 'blur(16px)',
  backgroundColor: 'color-mix(in srgb, var(--color2) 86%, transparent)',
  border: '1px solid color-mix(in srgb, var(--color12) 10%, transparent)',
})

export function Glass({ children, radius = 0, tintColor, style: callerStyle }: GlassProps) {
  return (
    <div {...surface} style={{ borderRadius: radius, backgroundColor: tintColor, ...callerStyle }}>
      {children}
    </div>
  )
}
