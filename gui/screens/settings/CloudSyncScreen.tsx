import { One, style, systemColor } from 'one'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { isLoopbackDaemonUrl } from '~/features/tm/localDaemonToken'
import { IS_MOBILE } from '~/features/tm/platform'
import { usePhonePairing } from '~/features/tm/cloud/usePhonePairing'
import { PhonePairing, pairingHint } from '~/screens/PhonePairing'
import { shareContent } from '~/interface/platform/shareContent'
import { Alert } from '~/interface/platform/alert'
import {
  cloudRoutePresentation,
  cloudSyncPresentation,
  useCloudTransportStatus,
} from '~/features/tm/cloud/useCloudTransportStatus'
import {
  currentPendingTrustedDevicePairing,
  subscribePendingTrustedDevicePairing,
} from '~/features/tm/cloud/pendingTrustedDevicePairing'
import { displayTrustedDeviceFingerprint } from '~/features/tm/cloud/trustedDeviceClient'
import { createBrowserBootstrapLinkFromConnectedDevice } from '~/features/tm/browserBootstrapIssuer'
import { useTeamMachineConnection } from '~/features/tm/store'
import { ConnectSheet } from '~/interface/tm/mobile/ConnectSheet'
import { InfoRow, PressRow, Row, Section, settingsCode, settingsNote, settingsProse } from './SettingsScreenRows'
import { MOBILE_CONNECTION_DOT_SIZE } from '~/interface/tm/mobile/mobileVisualTokens'
import { SettingsScreenChrome, isMacSettings, settingsGround } from './SettingsScreenChrome'
import { endpointAuthority } from '~/interface/tm/endpointDisplay'
import { useConformanceScenario } from '~/features/tm/conformanceScenarioContext'
import { column, fill, lines, row, singleLine, textSize } from '~/interface/layout'

const ios = process.env.VXRN_PLATFORM === 'ios'

const statusDot = style(column, { width: MOBILE_CONNECTION_DOT_SIZE, height: MOBILE_CONNECTION_DOT_SIZE, borderRadius: 999 })

const cloudSyncScreen = style(column, fill, { backgroundColor: settingsGround })

const cloudStatusDetails = style(column, fill, { gap: 'var(--c-space-0-5)' })

const cloudStatusTitle = style(textSize[5], {
  color: 'var(--color12)',
  fontWeight: '600',
  ...(ios && { fontSize: 17, lineHeight: '22px', fontWeight: '400', color: systemColor.label }),
})

const cloudStatusText = style(settingsNote, lines[2])

const cloudRouteDetail = style(settingsNote, singleLine)

const cloudExplanation = style(column, fill, { gap: 'var(--c-space-2-5)' })

export function CloudSyncScreen() {
  const conformanceScenario = useConformanceScenario()
  const cloud = useCloudTransportStatus()
  const connectionState = useTeamMachineConnection()
  const connection = connectionState.connection
  const local = !IS_MOBILE && isLoopbackDaemonUrl(connection.url)
  const [scanOpen, setScanOpen] = useState(false)
  const [browserLinkBusy, setBrowserLinkBusy] = useState(false)
  const [approvalCommandCopied, setApprovalCommandCopied] = useState(false)
  const livePendingPairing = useSyncExternalStore(
    subscribePendingTrustedDevicePairing,
    currentPendingTrustedDevicePairing,
    currentPendingTrustedDevicePairing,
  )
  const conformanceState = conformanceScenario?.drive?.scenarioState
  useEffect(() => {
    if (!conformanceState?.startsWith('settings-e06-')) return
    setScanOpen(conformanceState === 'settings-e06-scan-sheet')
    setBrowserLinkBusy(conformanceState === 'settings-e06-browser-busy-share')
  }, [conformanceState])
  const pendingPairing = conformanceState === 'cloud-b08-approval-needed-section'
    || conformanceState === 'cloud-b08-copy-press-feedback'
    ? {
        version: 1 as const,
        state: 'pending' as const,
        request_id: 'conformance-request-0001',
        network_id: 'conformance-network',
        device_id: 'conformance-phone',
        public_key: 'conformance-public-key',
        key_fingerprint: '0123456789abcdef0123456789abcdef',
        requested_at_ms: conformanceScenario?.nowMs ?? 0,
        expires_at_ms: (conformanceScenario?.nowMs ?? 0) + 300_000,
      }
    : livePendingPairing

  const presentation = cloudSyncPresentation(cloud)
  const on = cloud.mode === 'edge'
    || conformanceState === 'cloud-b08-cloud-on-state'
    || conformanceState === 'settings-e06-route-list'
    || conformanceState === 'settings-e06-browser-busy-share'
  const blocked = cloud.mode === 'blocked'
  const daemonHost = connection.url ? (endpointAuthority(connection.url) ?? connection.url) : null
  const approvalCommand = !local && pendingPairing
    ? `tm app relay device approve ${pendingPairing.request_id}`
    : null

  const shareBrowserLink = async () => {
    if (browserLinkBusy || !on) return
    setBrowserLinkBusy(true)
    try {
      const link = await createBrowserBootstrapLinkFromConnectedDevice()
      await shareContent({ message: link, url: link })
    } catch (error) {
      Alert.alert('Browser link unavailable', error instanceof Error ? error.message : String(error))
    }
    setBrowserLinkBusy(false)
  }

  const deviceLabel = IS_MOBILE ? 'phone' : isMacSettings ? 'Mac' : 'computer'
  return (
    <div {...cloudSyncScreen} data-testid="cloud-sync-screen">
      <SettingsScreenChrome detailTitle="Cloud sync">

          {local ? <PairPhoneSection key={connection.url} /> : null}

          <Section title="Status">
            <Row>
              <div {...statusDot} style={{ backgroundColor: `var(--${blocked || on ? presentation.color : 'color7'})` }} />
              <div {...cloudStatusDetails}>
                <span {...cloudStatusTitle}>
                  {on ? 'On' : blocked ? 'Not working' : 'Off'}
                </span>
                <span {...cloudStatusText} data-testid="cloud-sync-status">
                  {on
                    ? `${presentation.label}, ${
                        cloud.syncOrigin
                          ? (endpointAuthority(cloud.syncOrigin) ?? cloud.syncOrigin)
                          : 'no sync origin'
                      }`
                    : blocked
                      ? 'This build needs cloud sync, but no cloud credential is paired.'
                      : daemonHost
                        ? `This ${deviceLabel} talks straight to ${daemonHost}.`
                        : 'No daemon connected.'}
                </span>
              </div>
            </Row>
          </Section>

          {on ? (
            <Section
              title="Browser"
              footer="The link expires after ten minutes and can be used once. It contains no phone bearer or content key."
            >
              <PressRow
                testID="cloud-sync-share-browser-link"
                label={browserLinkBusy ? 'Creating browser link…' : 'Open ControlRoom in a browser'}
                onPress={() => void shareBrowserLink()}
                disabled={browserLinkBusy}
              />
            </Section>
          ) : null}

          {pendingPairing && approvalCommand ? (
            <Section
              title="Approval needed"
              footer="This request stays here while the app keeps pairing in the background."
            >
              <Row>
                <div {...cloudExplanation}>
                  <span {...settingsProse}>
                    On the computer you scanned, open Settings → Connection → Pair a phone.
                    Check that the fingerprints match, then choose Approve. You can also run this command there.
                  </span>
                  <span {...settingsCode} data-testid="cloud-pairing-approval-command">
                    {approvalCommand}
                  </span>
                  <span {...settingsCode} data-testid="cloud-pairing-fingerprint">
                    {displayTrustedDeviceFingerprint(pendingPairing.key_fingerprint)}
                  </span>
                </div>
              </Row>
              <PressRow
                testID={approvalCommandCopied
                  ? 'cloud-pairing-copy-feedback'
                  : 'cloud-pairing-copy-command'}
                label={approvalCommandCopied ? 'Approval command copied' : 'Copy approval command'}
                onPress={() => {
                  void One.Clipboard.setString(approvalCommand)
                    .then(() => setApprovalCommandCopied(true))
                    .catch((error) => {
                      Alert.alert('Copy failed', error instanceof Error ? error.message : String(error))
                    })
                }}
              />
            </Section>
          ) : null}

          <Section title="What it does">
            <Row>
              <div {...cloudExplanation}>
                <span {...settingsProse}>
                  A direct connection gives your phone access to one computer. With cloud sync,
                  an approved phone can see sessions across your Team Machine network.
                </span>
                <span {...settingsProse}>
                  Terminal output, files, and diffs come directly from the computer running the session.
                </span>
              </div>
            </Row>
          </Section>

          {on ? (
            <Section title="Machine data">
              {cloud.directRoutes.length > 0 ? (
                cloud.directRoutes.map((route) => {
                  const routePresentation = cloudRoutePresentation(route.kind)
                  return (
                    <Row key={route.machineID}>
                      <div {...statusDot} style={{ backgroundColor: `var(--${routePresentation.color})` }} />
                      <div {...cloudStatusDetails}>
                        <span {...cloudStatusTitle}>
                          {route.machineID}
                        </span>
                        <span
                          {...cloudRouteDetail}
                          data-testid={`cloud-route-${route.machineID}`}
                        >
                          {routePresentation.label},{' '}
                          {endpointAuthority(route.origin) ?? route.origin}
                        </span>
                      </div>
                    </Row>
                  )
                })
              ) : (
                <InfoRow label="Direct routes" value="open on demand" />
              )}
            </Section>
          ) : IS_MOBILE ? (
            <Section title="Turn it on">
              <Row>
                <div {...cloudExplanation}>
                  <span {...settingsProse}>
                    Use any Mac in your Team Machine network that already has cloud sync configured.
                    That Mac only confirms the phone. Pairing applies to the whole network.
                  </span>
                  <span {...settingsProse}>
                    The one-time pairing uses Tailscale so the Mac credential stays encrypted all
                    the way to the Mac. You can turn Tailscale off after cloud sync connects.
                  </span>
                  <span {...settingsNote}>
                    On that Mac, open Settings → Connection → Pair a phone and choose Show QR Code.
                    Scan it here, then check the fingerprint on both devices.
                  </span>
                </div>
              </Row>
              <PressRow
                testID="cloud-scan-qr"
                label="Scan QR code"
                onPress={() => setScanOpen(true)}
              />
            </Section>
          ) : null}
      </SettingsScreenChrome>

      <ConnectSheet
        open={scanOpen}
        onOpenChange={setScanOpen}
        initialMode="scan"
        initialUrl={connection.url}
        initialToken={connection.token}
        initialPin={connection.pin}
        status={connectionState.connection.status}
        error={connection.error}
        conformanceScannerState={conformanceState === 'settings-e06-scan-sheet' ? 'camera' : undefined}
        onConnect={(config) => {
          connectionState.configureConnection(config)
          setScanOpen(false)
        }}
      />
    </div>
  )
}

function PairPhoneSection() {
  const pairing = usePhonePairing()
  return (
    <Section title="Pair a phone">
      <Row>
        <div {...cloudExplanation}>
          <span {...settingsProse}>{pairingHint(pairing)}</span>
          <PhonePairing pairing={pairing} />
        </div>
      </Row>
      {!pairing.pending ? (
        <PressRow
          testID="show-phone-code"
          label={pairing.busy ? 'Preparing…' : pairing.qr ? 'Hide QR Code' : 'Show QR Code'}
          disabled={pairing.busy}
          onPress={pairing.qr ? pairing.hideCode : pairing.showCode}
        />
      ) : null}
    </Section>
  )
}
