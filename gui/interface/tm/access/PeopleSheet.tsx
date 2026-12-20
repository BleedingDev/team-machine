export type PeopleTarget = { id: string; title: string; kind: 'chat' | 'bot' | 'project'; helpers: boolean }
export function openPeopleSheet(_target: PeopleTarget) {}
export function PeopleSheetHost() {
  return null
}
