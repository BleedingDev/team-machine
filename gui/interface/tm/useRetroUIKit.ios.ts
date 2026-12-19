import type { IOSScreenHandles } from 'one'
import { UIColor, type UIScrollView } from 'one/ios/UIKit'
import { useEffect, useState } from 'react'

export function useRetroNavigationAppearance(enabled: boolean) {
  const [screen, setScreen] = useState<IOSScreenHandles | null>(null)
  const navigation = screen?.navigationController
  useEffect(() => {
    if (!enabled || !navigation) return
    let released = false
    const applied = navigation.navigationBar.then(async (bar) => {
      if (released) return
      const previous = await bar.overrideUserInterfaceStyle
      if (released) return
      await bar.setOverrideUserInterfaceStyle('dark')
      return { bar, previous }
    })
    void applied.catch(() => {})
    return () => {
      released = true
      void applied.then((result) => result?.bar.setOverrideUserInterfaceStyle(result.previous)).catch(() => {})
    }
  }, [enabled, navigation])
  return enabled ? setScreen : undefined
}

export function useRetroRefreshTint(enabled: boolean) {
  const [scroll, setScroll] = useState<UIScrollView | null>(null)
  useEffect(() => {
    if (!enabled || !scroll) return
    let released = false
    const painted = scroll.refreshControl.then(async (control) => {
      if (!control || released) return
      await control.setTintColor(UIColor.clear)
      return control
    })
    void painted.catch(() => {})
    return () => {
      released = true
      void painted.then((control) => control?.setTintColor(null)).catch(() => {})
    }
  }, [enabled, scroll])
  return enabled ? setScroll : undefined
}
