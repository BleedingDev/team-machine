import { style, systemColor } from 'one'
import { iOS } from 'one/ios'
import { useState, useSyncExternalStore } from 'react'
import {
  ACCESS_LEVEL_IDS,
  ACCESS_LEVELS,
  grantsFor,
  useAccessActions,
  useAccess,
  type AccessLevel,
  type AccessPerson,
} from '~/features/tm/access/access'
import { shareContent } from '~/interface/platform/shareContent'
import { Alert } from '~/interface/platform/alert'
import { HostedSymbol } from '../HostedSymbol.native'
import { NativeFormSheet } from '../NativeFormSheet'

const Swift = iOS

// the item whose People sheet is open. one sheet serves every row's menu.
export type PeopleTarget = { id: string; title: string; kind: 'chat' | 'bot' | 'project'; helpers: boolean }
let target: PeopleTarget | null = null
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
const readTarget = () => target
const show = (next: PeopleTarget | null) => {
  target = next
  listeners.forEach((listener) => listener())
}
export const openPeopleSheet = (next: PeopleTarget) => show(next)
const closePeopleSheet = () => show(null)

const REMOVE = 'remove'
const DETAILS = 'details'
const SECONDARY = { foregroundStyle: systemColor.secondaryLabel } as const
const ADD_ROW_HEIGHT = 38
const AVATAR_WIDTH = 30
const AVATAR_GAP = 12
const AVATAR = { fontSize: 28, foregroundStyle: systemColor.systemGray, frameWithWidthAndHeightAndAlignment: { width: AVATAR_WIDTH, height: AVATAR_WIDTH, alignment: 'center' } } as const
const PERSON_ROW_HEIGHT = 44
const personRow = style({ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: AVATAR_GAP })
const personRowSpacer = style({ flexGrow: 1 })
const addLabel = style({ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: AVATAR_GAP })

export function PeopleSheetHost() {
  const open = useSyncExternalStore(subscribe, readTarget)
  const [person, setPerson] = useState<string>()
  const state = useAccess()
  const viewing = person ? state.people.find((row) => row.id === person) : undefined
  return (
    <NativeFormSheet
      open={!!open}
      onOpenChange={(next) => {
        if (!next) {
          setPerson(undefined)
          closePeopleSheet()
        }
      }}
      title={viewing?.name ?? open?.title ?? ''}
      dismiss="done"
      closeLabel="Done"
      onBack={viewing ? () => setPerson(undefined) : undefined}
    >
      {open && viewing ? <PersonPage person={viewing} onRemoved={() => setPerson(undefined)} /> : null}
      {open && !viewing ? <AccessPage target={open} onOpenPerson={setPerson} /> : null}
    </NativeFormSheet>
  )
}

function AccessPage({ target, onOpenPerson }: { target: PeopleTarget; onOpenPerson: (id: string) => void }) {
  const state = useAccess()
  const { invitePerson, match, setAccess, setIncludeHelpers, removePerson } = useAccessActions()
  const grants = grantsFor(state, target.id)
  const invites = state.invites.filter(invite =>
    target.kind === 'project' ? invite.scope === target.id : !invite.scope?.startsWith('project:')
  )
  const others = state.people.filter((person) => !grants.some((grant) => grant.person === person.id))
  const direct = grants.filter(grant => grant.root === target.id)
  const helpers = direct.some(grant => grant.helpers)
  const names = grants.map((grant) => state.people.find((person) => person.id === grant.person)?.name).filter(Boolean)
  const who = names.length === 1 ? names[0] : 'They'
  const writes = grants.some((grant) => grant.level === 'write')
  const note = target.kind === 'project'
    ? 'Sharing includes all current and future chats in this project. Earlier messages stay private. Starting agents is off.'
    : grants.length === 0
    ? 'Only you can see this.'
    : [
        target.helpers && !helpers ? `${who} sees everything ${target.title} says, including what it reports from its helpers. Helper chats stay hidden.` : undefined,
        writes ? `Messages go to ${target.title}, which acts with its own permissions on your accounts.` : undefined,
      ].filter(Boolean).join(' ')
  const add = (action: string) => {
    if (action === 'invite') {
      Alert.prompt('Invite Someone New', 'Their name', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Invite',
          onPress: (value) => {
            const name = value?.trim()
            if (name) void invitePerson(name, target)
              .then(({ link }) => shareContent({ message: link }))
              .catch(error => Alert.alert('Could not invite', String(error)))
          },
        },
      ])
      return
    }
    setAccess(action, target, 'read')
  }
  return (
    <Swift.List testID="people-sheet" listStyle="insetGrouped" style={{ flex: 1 }}>
      {invites.map(invite => (
        <Swift.Section key={invite.id} title={invite.choices ? `Match the number on ${invite.name}’s device` : `Invited ${invite.name}`}>
          {invite.choices?.map(number => (
            <Swift.Button key={number} label={String(number)} onPress={() => match(invite.id, number)} />
          ))}
          <Swift.Button label="Cancel invitation" buttonRole="destructive" onPress={() => removePerson(invite.id)} />
        </Swift.Section>
      ))}
      <Swift.Section title="People with access" footer={target.helpers && direct.length ? undefined : note || undefined}>
        <PersonLabel name="You" detail="Owner" />
        {grants.map((grant) => {
          const person = state.people.find((row) => row.id === grant.person)
          if (!person) return null
          if (grant.root !== target.id) {
            const root = state.grants.find(row => row.target === grant.root && row.person === grant.person)
            return <PersonLabel key={person.id} name={person.name} detail={ACCESS_LEVELS[grant.level].label + ' via ' + root?.title} />
          }
          return (
            <Swift.Slot key={grant.person} height={PERSON_ROW_HEIGHT}>
              <Swift.Menu
                testID={`people-sheet-level-${person.id}`}
                style={{ height: PERSON_ROW_HEIGHT, justifyContent: 'center' }}
                accessibilityLabel={`${person.name}, ${ACCESS_LEVELS[grant.level].label}`}
                items={[
                  ...ACCESS_LEVEL_IDS.map((level) => ({
                    type: 'action' as const,
                    id: level,
                    title: ACCESS_LEVELS[level].label,
                    ...(level === grant.level ? { systemImage: 'checkmark' as const } : {}),
                  })),
                  { type: 'divider' as const, id: 'levels-end' },
                  { type: 'action' as const, id: DETAILS, title: `About ${person.name.split(' ')[0]}`, systemImage: 'person.crop.circle' as const },
                  { type: 'action' as const, id: REMOVE, title: 'Remove Access', systemImage: 'minus.circle' as const, role: 'destructive' as const },
                ]}
                onAction={(action) => {
                  if (action === DETAILS) onOpenPerson(person.id)
                  else setAccess(person.id, target, action === REMOVE ? null : (action as AccessLevel))
                }}
              >
                <div {...personRow}>
                  <HostedSymbol name="person.crop.circle.fill" size={28} color={systemColor.systemGray} box={AVATAR_WIDTH} />
                  <Swift.Text text={person.name} swiftStyle={{ fontSize: 17, foregroundStyle: systemColor.label }} />
                  <div {...personRowSpacer} />
                  <Swift.Text text={ACCESS_LEVELS[grant.level].label} swiftStyle={{ fontSize: 17, foregroundStyle: systemColor.secondaryLabel }} />
                  <HostedSymbol name="chevron.up.chevron.down" size={12} color={systemColor.tertiaryLabel} box={14} />
                </div>
              </Swift.Menu>
            </Swift.Slot>
          )
        })}
        <Swift.Slot height={ADD_ROW_HEIGHT}>
        <Swift.Menu
          testID="people-sheet-add"
          style={{ height: ADD_ROW_HEIGHT, justifyContent: 'center' }}
          accessibilityLabel="Add People"
          items={[
            ...others.map((person) => ({ type: 'action' as const, id: person.id, title: person.name, systemImage: 'person.crop.circle' as const })),
            { type: 'action' as const, id: 'invite', title: 'Invite Someone New…', systemImage: 'envelope' as const },
          ]}
          onAction={add}
        >
          {/* a menu trigger hosts views rather than a SwiftUI label, so this rebuilds its symbol and title. */}
          <div {...addLabel}>
            <HostedSymbol name="person.badge.plus" size={19} color={systemColor.systemBlue} box={AVATAR_WIDTH} />
            <Swift.Text text="Add People" swiftStyle={{ fontSize: 17, foregroundStyle: systemColor.systemBlue }} />
          </div>
        </Swift.Menu>
        </Swift.Slot>
      </Swift.Section>
      {target.helpers && direct.length ? (
        <Swift.Section footer={note || undefined}>
          <Swift.Toggle label="Include helper chats" isOn={helpers} onIsOnChange={(on) => setIncludeHelpers(target.id, on)} />
        </Swift.Section>
      ) : null}
    </Swift.List>
  )
}

function PersonPage({ person, onRemoved }: { person: AccessPerson; onRemoved: () => void }) {
  const state = useAccess()
  const { removePerson } = useAccessActions()
  const first = person.name.split(' ')[0]
  const grants = state.grants.filter(grant =>
    grant.person === person.id && (grant.root === grant.target || !grant.scope.startsWith('project:'))
  )
  return (
    <Swift.List testID="people-sheet-person" listStyle="insetGrouped" style={{ flex: 1 }}>
      <Swift.Section title={`${first} can see`} footer={grants.length ? undefined : `${first} can't see anything yet.`}>
        {grants.map((grant) => (
          <Swift.LabeledContent key={grant.scope + grant.target} label={grant.target.startsWith('project:') ? grant.title + ' · Project' : grant.title} value={ACCESS_LEVELS[grant.level].label} />
        ))}
      </Swift.Section>
      <Swift.Section title="Starting agents">
        <Swift.LabeledContent label="Can start agents" value="Off" />
      </Swift.Section>
      <Swift.Section>
        <Swift.Button
          label={`Remove ${first}`}
          buttonRole="destructive"
          onPress={() => {
            removePerson(person.id)
            onRemoved()
          }}
        />
      </Swift.Section>
    </Swift.List>
  )
}

function PersonLabel({ name, detail }: { name: string; detail?: string }) {
  return (
    <Swift.HStack spacing={AVATAR_GAP}>
      <Swift.Image systemName="person.crop.circle.fill" swiftStyle={AVATAR} />
      <Swift.VStack alignment="leading" spacing={2}>
        <Swift.Text text={name} swiftStyle={{ font: 'body', foregroundStyle: systemColor.label }} />
        {detail ? <Swift.Text text={detail} swiftStyle={{ font: 'subheadline', ...SECONDARY }} /> : null}
      </Swift.VStack>
    </Swift.HStack>
  )
}
