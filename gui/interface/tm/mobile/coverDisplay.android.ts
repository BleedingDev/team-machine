import { useSizeClass } from 'one'
import { activity } from 'one/android-runtime'
import { useState } from 'react'

export function useFoldable() {
  const [foldable] = useState(() =>
    activity().getPackageManager().hasSystemFeature('android.hardware.sensor.hinge_angle'),
  )
  return foldable
}

export function useCoverDisplay() {
  const { horizontal } = useSizeClass()
  return useFoldable() && horizontal === 'compact'
}
