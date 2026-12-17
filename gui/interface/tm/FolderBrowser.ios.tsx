import { systemColor } from 'one'
import { iOS } from 'one/ios'
import { NativeForm, NativeSection } from '~/ui/NativeChoice'
import { RowButton } from './mobile/next/RowButton.native'
import { NativeFormSheet } from './NativeFormSheet.ios'
import { useFolderBrowser, type FolderBrowserProps } from './folderBrowserState'

const Swift = iOS

// the iPhone browser presents as its own sheet while mounted: Cancel and Choose
// in the bar, the Up row and the folders below with the Code tab's symbols.
export function FolderBrowser({ machineId, initialPath, onChoose, onCancel }: FolderBrowserProps) {
  const browser = useFolderBrowser(machineId, initialPath)
  const { entries } = browser
  return (
    <NativeFormSheet
      open
      size="large"
      onOpenChange={(next) => {
        if (!next) onCancel()
      }}
      title={browser.title}
      confirm={{ label: 'Choose', disabled: !browser.chosen, testID: 'folder-browser-choose', onPress: () => browser.chosen && onChoose(browser.chosen) }}
    >
      <NativeForm>
        <NativeSection footer={browser.path === '~' ? undefined : browser.path}>
          {browser.up ? <RowButton label={browser.up.label} subtitle="Up" symbol="arrow.left" chevron={false} onPress={browser.up.onPress} /> : null}
          {entries.status === 'loading' ? <Swift.ProgressView /> : null}
          {entries.status === 'error' ? <Swift.Text text={entries.message} swiftStyle={{ foregroundStyle: systemColor.systemRed }} /> : null}
          {entries.status === 'ready' && entries.value.length === 0 ? (
            <Swift.Text text="No folders" swiftStyle={{ foregroundStyle: systemColor.secondaryLabel }} />
          ) : null}
          {entries.status === 'ready' ? entries.value.map((entry) => (
            <RowButton
              key={entry.name}
              label={entry.name}
              subtitle={entry.branch}
              symbol={entry.branch ? 'arrow.triangle.branch' : 'folder.fill'}
              symbolColor="blue"
              onPress={() => browser.open(entry.name)}
            />
          )) : null}
        </NativeSection>
      </NativeForm>
    </NativeFormSheet>
  )
}
