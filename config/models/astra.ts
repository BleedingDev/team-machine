import { defineModel } from 'team-machine'

export default defineModel({ provider: 'codex', id: 'gpt-6.3-astra', label: 'Astra 6.3', size: 'lg', effort: { light: 'medium', standard: 'high', hard: 'xhigh', max: 'xhigh' }, compatibleWith: { effort: ['low', 'medium', 'high', 'xhigh', 'max'] } })
