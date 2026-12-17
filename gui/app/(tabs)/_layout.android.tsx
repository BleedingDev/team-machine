import { Tabs, style, useIsFocused, useKeyboardValues, useRouter, useSafeAreaInsets, useSegments } from 'one'
import { useCurrent } from 'one/values'
import { startTransition, useEffect, useState, type ReactNode } from 'react'
import { column, fill, row } from '~/interface/layout'
import { ShellBottomInset } from '~/interface/tm/mobile/next/shellListMargin'
import { useShellTabBadges } from '~/interface/tm/mobile/next/useShellTabBadges'
import { ChatDock } from '~/interface/tm/mobile/TabScene.android'
import { reselectTab } from '~/interface/tm/mobile/tabReselect'
import { ShellOverviewProvider, useShellOverviewCardsSource } from '~/interface/tm/useShellOverviewCards'
import { workspaceSections, workspaceTabRoutes } from '~/interface/tm/workspace/sections'

const BAR_HEIGHT = 52
const CHATS_FADE_RISE = 84
// the nested stacks mount on their real route entries on first visit
const WARM_PAGE_COUNT = 3
const tabs = workspaceSections.map((section) => ({
  ...section,
  route: section.id === 'chats' ? 'index' : section.id,
}))

const shell = style(column, fill, { position: 'relative', backgroundColor: 'var(--color1)' })
const bar = style({
  position: 'absolute',
  bottom: 0,
  left: 0,
  right: 0,
  pointerEvents: 'none',
})
const tabStrip = style(row, {
  position: 'absolute',
  left: 0,
  right: 0,
  alignItems: 'flex-start',
  justifyContent: 'space-evenly',
  paddingInline: 12,
  pointerEvents: 'none',
})
const fade = style({
  position: 'absolute',
  top: 0,
  bottom: 0,
  left: 0,
  right: 0,
  pointerEvents: 'none',
  backdropFilter: 'blur(14px)',
  backgroundImage: 'linear-gradient(to bottom, transparent, color-mix(in srgb, var(--color1) 90%, transparent) 30px, var(--color1))',
})
const chatsFade = {
  backgroundImage: `linear-gradient(to bottom, transparent, color-mix(in srgb, var(--color1) 97%, transparent) ${CHATS_FADE_RISE}px, var(--color1))`,
}
const tab = style(row, {
  position: 'relative',
  width: 52,
  height: BAR_HEIGHT,
  alignItems: 'center',
  justifyContent: 'center',
  borderWidth: 0,
  backgroundColor: 'transparent',
  pointerEvents: 'auto',
})
const badgeStyle = style({
  position: 'absolute',
  top: 5,
  left: 32,
  minWidth: 14,
  paddingInline: 3,
  borderRadius: 7,
  fontSize: 10,
  fontWeight: '600',
  lineHeight: '14px',
  textAlign: 'center',
  color: 'var(--color1)',
  backgroundColor: 'var(--color12)',
})

function ShellOverview({ children }: { children: ReactNode }) {
  return <ShellOverviewProvider value={useShellOverviewCardsSource()}>{children}</ShellOverviewProvider>
}

function TabBar({ height }: { height: number }) {
  const [group, section = 'index', child] = useSegments()
  const router = useRouter()
  const focused = useIsFocused()
  const keyboardVisible = useCurrent(useKeyboardValues().visible)
  const badges = useShellTabBadges()
  if (!focused || keyboardVisible || group !== '(tabs)' || !tabs.some(({ route }) => route === section)) return null
  const chats = section === 'index'
  const rise = chats ? CHATS_FADE_RISE : 0

  return (
    <div {...bar} style={{ height: height + rise }}>
      <div {...fade} style={chats ? chatsFade : undefined} aria-hidden />
      <div {...tabStrip} style={{ bottom: height - BAR_HEIGHT }} role="tablist" aria-label="Workspace">
        {tabs.map(({ id, label, icon: Icon, route }) => {
          const active = section === route
          const badge = id in badges ? badges[id as keyof typeof badges] : undefined
          return (
            <button
              {...tab}
              key={id}
              type="button"
              role="tab"
              aria-label={badge ? `${label}, ${badge}` : label}
              aria-selected={active}
              onClick={() => {
                if (active && !child) reselectTab(id)
                else void router.navigate(workspaceTabRoutes[id].href, { scroll: false })
              }}
            >
              <Icon size={23} color={active ? 'var(--color12)' : 'var(--color10)'} strokeWidth={active ? 2.5 : 1.65} />
              {badge ? <span {...badgeStyle} aria-hidden>{badge}</span> : null}
            </button>
          )
        })}
      </div>
      {chats ? <ChatDock bottom={height} /> : null}
    </div>
  )
}

export default function TabsLayout() {
  const { top, bottom } = useSafeAreaInsets()
  const height = BAR_HEIGHT + bottom
  const [warmTabs, setWarmTabs] = useState(1)
  useEffect(() => {
    if (warmTabs === WARM_PAGE_COUNT) return
    const frame = requestAnimationFrame(() => startTransition(() => setWarmTabs(warmTabs + 1)))
    return () => cancelAnimationFrame(frame)
  }, [warmTabs])

  return (
    <div {...shell}>
      <ShellBottomInset.Provider value={height}>
        <ShellOverview>
          <Tabs
            initialRouteName="index"
            screenOptions={{
              inactive: 'keep',
              tabBarHidden: true,
              sceneStyle: { paddingTop: top, backgroundColor: 'var(--color1)' },
            }}
          >
            {tabs.map(({ id, label, route }, index) => (
              <Tabs.Screen key={id} name={route} options={{ title: label, lazy: index >= warmTabs }} />
            ))}
            <Tabs.Screen name="inbox" options={{ href: null }} />
            <Tabs.Screen name="share" options={{ href: null }} />
            <Tabs.Screen name="sites" options={{ href: null }} />
          </Tabs>
        </ShellOverview>
      </ShellBottomInset.Provider>
      <TabBar height={height} />
    </div>
  )
}
