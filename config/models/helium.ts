import { defineModel } from 'team-machine'

export default defineModel({ provider: 'agy', id: 'gemini-helium', label: 'Gemini Helium', effort: { light: 'low', standard: 'medium', hard: 'high', max: 'xhigh' } })
