import { style, systemColor, usePathname, useRouter } from 'one'
import { macOS } from 'one/macos'
import { ProcessInfo } from 'one/macos/Foundation'
import { useEffect, useState, type ReactNode } from 'react'
import { getLaunchDaemonPairingSync, getLocalDaemonTokenSync } from 'tm-local-token'
import { hydrateLaunchConnection } from '~/macos/launchConnection'
import { MoveToApplications } from '../../macos/native/MoveToApplicationsHost/MoveToApplications.swift'
import { useLocalDaemonStartup } from '~/features/tm/localDaemonStartup'
import { useMacStartupSettled } from '~/features/tm/macLaunchState'
import { reopenOnboarding } from '~/features/onboarding/onboardingModel'
import { DaemonStartupStep } from '~/screens/onboarding/OnboardingSteps'
import { NEW_CHAT_HREF } from './workspace/chats/chatUrl'
import { connectionConfig } from '~/features/tm/connectionConfig'
import { DEV_DEFAULT_TEAM_MACHINE_URL } from '~/features/tm/connectionDefaultUrl'
import { setStoredDemoLaunch, storedDemoLaunch } from '~/features/tm/demoLaunchFlag'
import { FIXTURE_ONLY } from '~/features/tm/storeConfig'
import { useTeamMachineConnection, useTeamMachineConnectionValue } from '~/features/tm/store'
import { column, fill, row } from '~/interface/layout'
import { copyText } from '~/interface/platform/siteActions'
import { reloadApp } from '~/interface/platform/reloadApp'
import { Linking } from '~/interface/platform/linking'
import { INSTALL_COMMAND } from './installCommand'
import { openConnectionLink } from './mobile/connectionLink'
import logo from '../../assets/ios.xcassets/TeamMachineLogo.imageset/logo-tm.png?url'

const POLL_MS = 1500

const hasLocalDaemonCredential = () => !!getLocalDaemonTokenSync() || !!getLaunchDaemonPairingSync()
// the Mac App Store build cannot read ~/.team-machine, so it pairs through the link tm setup prints.
const sandboxed = !!ProcessInfo.processInfo.environment.APP_SANDBOX_CONTAINER_ID

function FirstRunOnboardingRedirect() {
  const router = useRouter()
  const pathname = usePathname()
  // the empty chat list normally opens /new after Zero connects. setup must work before that.
  useEffect(() => {
    if (pathname === '/') {
      reopenOnboarding()
      void router.replace(NEW_CHAT_HREF, { scroll: false })
    }
  }, [pathname, router])
  return null
}

// a Mac that has never run tm setup, or whose saved daemon refuses it: install, wait for the
// local daemon, or try the demo.
export function MacFirstRun({ children }: { children: ReactNode }) {
  const [firstRun] = useState(() =>
    !FIXTURE_ONLY && !connectionConfig.getBaseUrl() && !hasLocalDaemonCredential(),
  )
  const [done, setDone] = useState(false)
  const { status, error } = useTeamMachineConnectionValue()
  const refused = status === 'error' && !!error?.startsWith('401')
  const linked = useConnectionLinks()
  const startup = useLocalDaemonStartup()
  const starting = firstRun && startup && startup.status !== 'running'
  const settled = useMacStartupSettled()
  useEffect(() => {
    if (settled && !firstRun) void MoveToApplications.offerIfNeeded()
  }, [firstRun, settled])
  if (storedDemoLaunch()) {
    return (
      <div {...demoShell}>
        <div {...demoBody}>{children}</div>
        <DemoBanner />
      </div>
    )
  }
  if (!firstRun && !connectionConfig.isHydrated() && startup?.status === 'failed') {
    return <div {...panel}><DaemonStartupStep startup={startup} /></div>
  }
  if (!connectionConfig.isHydrated()) return starting ? <><FirstRunOnboardingRedirect />{children}</> : children
  if (!refused && (!firstRun || done || startup)) return starting ? <><FirstRunOnboardingRedirect />{children}</> : children
  return <FirstRunPanel linked={linked.paired} openLink={linked.open} onConnected={() => setDone(true)} />
}

// connect links (team-machine://connect) from tm setup or tm app connect pair this app, as on iPhone.
function useConnectionLinks() {
  const { configureConnection } = useTeamMachineConnection()
  const [paired, setPaired] = useState(false)
  const [open] = useState(() => (url: string) =>
    openConnectionLink(url, {
      configureConnection,
      closeConnect: () => {},
      dismissKeyboard: () => {},
      openManualConnect: () => {},
      isCancelled: () => false,
    }).then((result) => {
      if (result !== 'ignored') setPaired(true)
    }),
  )
  useEffect(() => {
    void Linking.initialURL().then((url) => {
      if (url) void open(url)
    })
    return Linking.subscribe((url) => void open(url))
  }, [open])
  return { paired, open }
}

function FirstRunPanel({
  linked,
  openLink,
  onConnected,
}: {
  linked: boolean
  openLink: (url: string) => Promise<void>
  onConnected: () => void
}) {
  const { configureConnection } = useTeamMachineConnection()
  const { status } = useTeamMachineConnectionValue()
  const [credential, setCredential] = useState(false)
  const [copied, setCopied] = useState(false)
  const [pasted, setPasted] = useState('')
  const found = (credential || linked) && status === 'live'

  // tm setup writes the daemon credential; reread it until it appears, then connect with it.
  useEffect(() => {
    if (credential || sandboxed) return
    const timer = setInterval(() => {
      hydrateLaunchConnection()
      if (!hasLocalDaemonCredential()) return
      setCredential(true)
      // the loopback client attaches the local credential itself, so only the address is saved.
      configureConnection({ baseUrl: DEV_DEFAULT_TEAM_MACHINE_URL })
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [configureConnection, credential])

  const exploreDemo = () => {
    setStoredDemoLaunch(true)
    void reloadApp()
  }

  return (
    <div {...panel} data-testid="mac-first-run">
      <div {...content}>
        <img {...brandMark} src={logo} alt="Team Machine" />
        <div {...heading}>
          <span {...title}>{found ? 'Team Machine is ready' : 'Set up Team Machine'}</span>
          <span {...lead}>
            {found
              ? 'Found Team Machine running on this Mac.'
              : sandboxed
                ? 'Run this in Terminal to install Team Machine on this Mac. When setup shows a pairing link, click it to connect this app.'
                : 'Run this in Terminal to install Team Machine on this Mac. This window connects as soon as setup finishes.'}
          </span>
        </div>

        {found ? (
          <macOS.Button testID="mac-first-run-connect" title="Connect" prominent onPress={onConnected} style={WIDE_BUTTON} />
        ) : (
          <>
            <div {...commandBox}>
              <span {...commandText} data-testid="mac-first-run-command">{INSTALL_COMMAND}</span>
              <macOS.Button
                testID="mac-first-run-copy"
                title={copied ? 'Copied' : 'Copy'}
                systemImage={copied ? 'checkmark' : 'doc.on.doc'}
                onPress={() => void copyText(INSTALL_COMMAND).then((ok) => setCopied(ok !== false))}
                style={COPY_BUTTON}
              />
            </div>
            {sandboxed ? (
              <div {...pasteColumn}>
                <span {...demoHint}>
                  Already installed? Run <code {...inlineCode}>tm app connect --setup</code> and click its link, or paste it here.
                </span>
                <div {...pasteRow}>
                  <input
                    {...pasteField}
                    data-testid="mac-first-run-link"
                    value={pasted}
                    onChange={(event) => setPasted(event.currentTarget.value)}
                    placeholder="team-machine://connect?..."
                    autoCapitalize="none"
                    autoCorrect="off"
                  />
                  <macOS.Button
                    testID="mac-first-run-pair"
                    title="Connect"
                    prominent
                    disabled={!pasted.trim()}
                    onPress={() => void openLink(pasted.trim())}
                    style={COPY_BUTTON}
                  />
                </div>
              </div>
            ) : (
              <div {...waitingRow}>
                <macOS.Image systemName="hourglass" size={12} tintColor={systemColor.secondaryLabel} style={WAITING_ICON} />
                <span {...waitingText}>Waiting for Team Machine on this Mac…</span>
              </div>
            )}
          </>
        )}

        {found ? null : (
          <div {...demoRow}>
            <span {...demoHint}>Not ready to install?</span>
            <macOS.Button testID="mac-first-run-demo" title="Explore Demo" onPress={exploreDemo} style={DEMO_BUTTON} />
          </div>
        )}
      </div>
    </div>
  )
}

function DemoBanner() {
  const leave = () => {
    setStoredDemoLaunch(false)
    void reloadApp()
  }
  return (
    <div {...bannerWrap} data-testid="mac-demo-banner">
      <div {...bannerLeft}>
        <span {...bannerDot} />
        <span {...bannerLabel}>Demo Workspace</span>
        <span {...bannerHint}>Sample data · changes stay local</span>
      </div>
      <macOS.Button testID="mac-demo-connect" title="Connect Mac" prominent onPress={leave} style={BANNER_BUTTON} />
    </div>
  )
}

const WIDE_BUTTON = { width: 160, height: 28 } as const
const COPY_BUTTON = { width: 84, height: 28 } as const
const DEMO_BUTTON = { width: 120, height: 28 } as const
const BANNER_BUTTON = { width: 110, height: 24, flexShrink: 0 } as const
const WAITING_ICON = { width: 14, height: 14 } as const
const FIELD_BORDER = `1px solid ${systemColor.separator}`

const panel = style(column, fill, {
  alignItems: 'center',
  justifyContent: 'center',
  padding: 32,
})

const content = style(column, {
  width: '100%',
  maxWidth: 520,
  alignItems: 'flex-start',
  gap: 20,
})

const brandMark = style({ display: 'block', width: 44, height: 28, objectFit: 'contain' })

const heading = style(column, { gap: 6 })

const title = style({
  fontFamily: 'var(--f-family)',
  fontSize: 22,
  lineHeight: '28px',
  fontWeight: '700',
  color: 'var(--color12)',
})

const lead = style({
  fontFamily: 'var(--f-family)',
  fontSize: 13,
  lineHeight: '18px',
  color: 'var(--color10)',
})

const commandBox = style(row, {
  width: '100%',
  alignItems: 'center',
  gap: 12,
  paddingLeft: 12,
  paddingRight: 8,
  paddingTop: 8,
  paddingBottom: 8,
  borderRadius: 8,
  border: FIELD_BORDER,
})

const commandText = style(fill, {
  fontFamily: 'var(--f-family-mono)',
  fontSize: 12,
  lineHeight: '17px',
  color: 'var(--color12)',
  userSelect: 'text',
})

const waitingRow = style(row, { alignItems: 'center', gap: 6 })

const waitingText = style({
  fontFamily: 'var(--f-family)',
  fontSize: 12,
  lineHeight: '16px',
  color: 'var(--color10)',
})

const demoRow = style(row, { alignItems: 'center', gap: 10, paddingTop: 8 })

const pasteColumn = style(column, { width: '100%', gap: 8 })

const pasteRow = style(row, { width: '100%', alignItems: 'center', gap: 12 })

const pasteField = style(fill, {
  paddingLeft: 12,
  paddingRight: 12,
  paddingTop: 8,
  paddingBottom: 8,
  borderRadius: 8,
  border: FIELD_BORDER,
  backgroundColor: 'transparent',
  fontFamily: 'var(--f-family-mono)',
  fontSize: 12,
  lineHeight: '17px',
  color: 'var(--color12)',
})

const inlineCode = style({ fontFamily: 'var(--f-family-mono)', fontSize: 12, color: 'var(--color12)' })

const demoHint = style({
  fontFamily: 'var(--f-family)',
  fontSize: 13,
  lineHeight: '18px',
  color: 'var(--color10)',
})

const demoShell = style(column, fill, { minWidth: 0, minHeight: 0 })
const demoBody = style(column, fill, { minWidth: 0, minHeight: 0, position: 'relative' })

// slim non-overlapping bottom status strip so demo controls never cover toolbar items,
// Dashboard cards, Code diff stats, or narrow chat text
const bannerWrap = style(row, {
  flexShrink: 0,
  height: 36,
  paddingLeft: 14,
  paddingRight: 10,
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  backgroundColor: 'var(--color2)',
  borderTopWidth: 0.5,
  borderTopStyle: 'solid',
  borderTopColor: systemColor.separator,
})

const bannerLeft = style(row, fill, {
  alignItems: 'center',
  gap: 8,
  minWidth: 0,
  overflow: 'hidden',
})

const bannerDot = style({
  width: 6,
  height: 6,
  borderRadius: 3,
  flexShrink: 0,
  backgroundColor: 'var(--blue10)',
})

const bannerLabel = style({
  fontFamily: 'var(--f-family)',
  fontSize: 12,
  lineHeight: '16px',
  fontWeight: '600',
  color: 'var(--color12)',
  flexShrink: 0,
})

const bannerHint = style({
  fontFamily: 'var(--f-family)',
  fontSize: 12,
  lineHeight: '16px',
  color: 'var(--color10)',
  flexShrink: 1,
  minWidth: 0,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
})
