import { exec } from 'node:child_process'
import { promisify } from 'node:util'
import type { Ctx, ScriptRun, ScheduleSpec } from './index.js'

export type WidgetTarget =
  | { session: string }
  | { task: string }
  | { url: string }
  | { route: string }
  | { action: string; args?: Record<string, string> }

export type WidgetChart = {
  kind: 'chart'
  caption: string
  unit: string
  series: { label: string; color: number }[]
  ranges: Record<string, { start_ms: number; bin_ms: number; counts: number[][] }>
}

export type WidgetMetric = {
  label: string
  value: number | null
  unit: 'count' | 'duration' | 'percent' | 'age'
  at_ms?: number
  target?: number
  danger?: number
  better?: 'lower' | 'higher'
}

export type WidgetRow = {
  id: string
  title: string
  subtitle?: string
  trailing?: string
  at_ms?: number
  tone?: 'accent' | 'positive' | 'warning' | 'danger'
  color?: number
  progress?: number | { started_ms: number; eta_ms: number; step?: string }
  open?: WidgetTarget
  actions?: string[]
}

export type WidgetSource = { id: string; label: string; ok: boolean; checked_at_ms: number; error?: string }
export type WidgetValue = WidgetChart | WidgetMetric[] | WidgetRow[]
export type WidgetPublish = { values: Record<string, WidgetValue>; sources?: WidgetSource[] }
type Kinds = Record<string, 'chart' | 'metrics' | 'rows'>

type Check = (value: unknown) => boolean
const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const string = (v: unknown): v is string => typeof v === 'string'
const number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const timestamp: Check = v => number(v) && Number.isSafeInteger(v) && v >= 0
const list = (check: Check): Check => v => Array.isArray(v) && v.every(check)
const record = (check: Check): Check => v => object(v) && Object.values(v).every(check)
const optional = (check: Check): Check => v => v === undefined || check(v)
const oneOf = (...choices: string[]): Check => v => string(v) && choices.includes(v)
const shape = (fields: Record<string, Check>): Check => v => object(v) &&
  Object.keys(v).every(key => Object.hasOwn(fields, key)) && Object.entries(fields).every(([key, check]) => check(v[key]))

const source = shape({ id: string, label: string, ok: v => typeof v === 'boolean', checked_at_ms: timestamp, error: optional(string) })
const metric = shape({
  label: string, value: v => v === null || number(v), unit: oneOf('count', 'duration', 'percent', 'age'),
  at_ms: optional(timestamp), target: optional(number), danger: optional(number), better: optional(oneOf('lower', 'higher')),
})
const chart = shape({
  kind: oneOf('chart'), caption: string, unit: string, series: list(shape({ label: string, color: timestamp })),
  ranges: record(shape({ start_ms: timestamp, bin_ms: v => timestamp(v) && v !== 0, counts: list(list(number)) })),
})
const progress = shape({ started_ms: timestamp, eta_ms: timestamp, step: optional(string) })
const secureURL: Check = v => string(v) && URL.canParse(v) && new URL(v).protocol === 'https:'

export function validators(actions: Record<string, unknown>, kinds: Kinds = {}) {
  const action: Check = v => string(v) && Object.hasOwn(actions, v)
  const targets = [
    shape({ session: string }), shape({ task: string }), shape({ url: secureURL }),
    shape({ route: v => string(v) && /^\/(?![\/\\])/.test(v) }),
    shape({ action, args: optional(record(string)) }),
  ]
  const target: Check = v => targets.some(check => check(v))
  const row = shape({
    id: string, title: string, subtitle: optional(string), trailing: optional(string), at_ms: optional(timestamp),
    tone: optional(oneOf('accent', 'positive', 'warning', 'danger')), color: optional(timestamp),
    progress: optional(v => number(v) ? v >= 0 && v <= 1 : progress(v)), open: optional(target), actions: optional(list(action)),
  })
  const envelope = shape({ values: object, sources: optional(list(source)) })
  const checks = { chart, rows: list(row), metrics: list(metric) }
  return {
    target,
    publish(input: unknown): WidgetPublish {
      if (Buffer.byteLength(JSON.stringify(input)) > 32 * 1024) throw Error('widget publish exceeds 32 KB')
      if (!envelope(input)) throw Error('expected widget values and optional sources')
      const data = input as WidgetPublish
      for (const [key, value] of Object.entries(data.values)) {
        const valid = Object.hasOwn(kinds, key) ? checks[kinds[key]!](value) : Object.values(checks).some(check => check(value))
        if (!valid) throw Error(`invalid widget value at ${key}`)
      }
      return data
    },
  }
}

export type WidgetSize = 'tiny' | 'small' | 'medium' | 'large'
export type WidgetAction = { title: string; script: string; symbol?: string; confirm?: string; destructive?: boolean }
export type WidgetOption = { label: string; choices: Record<string, string>; default: string }
export type WidgetSpec = {
  title: string
  symbol: string
  to?: WidgetTarget
  place?: Partial<Record<'dashboard' | 'tasks' | 'code', WidgetSize>> & { chat?: boolean }
  options?: Record<string, WidgetOption>
  actions?: Record<string, WidgetAction>
  collect?: Pick<ScheduleSpec, 'machines' | 'timeout' | 'env' | 'notify'> & {
    every: string
    staleAfter?: string
    secrets?: string[]
    run(ctx: Ctx & Pick<ScriptRun, 'sh'>, input: { previous: WidgetPublish['values'] }): WidgetPublish | Promise<WidgetPublish>
  }
}

const sizes = oneOf('tiny', 'small', 'medium', 'large')
const boolean: Check = v => typeof v === 'boolean'
const spec = shape({
  title: string, symbol: string, to: optional(object),
  place: optional(shape({ dashboard: optional(sizes), tasks: optional(sizes), code: optional(sizes), chat: optional(boolean) })),
  options: optional(record(shape({ label: string, choices: record(string), default: string }))),
  actions: optional(record(shape({ title: string, script: string, symbol: optional(string), confirm: optional(string), destructive: optional(boolean) }))),
  collect: optional(shape({
    every: string, machines: optional(list(string)), timeout: optional(string), env: optional(record(string)), notify: optional(string),
    staleAfter: optional(string), secrets: optional(list(string)), run: v => typeof v === 'function',
  })),
})

const attributes: Record<string, string[]> = {
  Widget: ['size', 'title', 'symbol', 'to'],
  Chart: ['data', 'range', 'legend'],
  MetricGrid: ['data', 'columns', 'limit'],
  Metric: ['data', 'size'],
  List: ['data', 'title', 'collapsed', 'limit', 'empty'],
}

export function widgetDefinition(id: string, input: WidgetSpec, files: Map<string, string>, scripts: Set<string>) {
  if (!spec(input) || !input.title.trim() || !input.symbol.trim()) throw Error('invalid widget definition')
  const { collect, ...metadata } = input
  const kinds: Kinds = Object.create(null)
  const checks = validators(input.actions ?? {}, kinds)
  if (input.to && !checks.target(input.to)) throw Error('invalid widget target')
  for (const action of Object.values(input.actions ?? {})) {
    if (!scripts.has(action.script)) throw Error(`missing script ${action.script}`)
  }
  for (const option of Object.values(input.options ?? {})) {
    if (!Object.hasOwn(option.choices, option.default)) throw Error(`unknown choice ${option.default}`)
  }
  const previewFile = files.get('preview.json')
  if (!previewFile) throw Error('missing preview.json')
  const preview = JSON.parse(previewFile)
  if (!object(preview)) throw Error('expected values in preview.json')
  const sources: Record<string, string> = {}
  const data = new Set<string>()
  for (const [name, body] of files) {
    if (!name.endsWith('.md')) continue
    const size = name.slice(0, -3)
    if (!sizes(size)) throw Error(`unsupported size ${size}`)
    const source = body.trim()
    const tags = source.match(/<[^<>]+>/g) ?? []
    if (tags.length < 2 || !/^<Widget\s/.test(tags[0]!) || tags.at(-1) !== '</Widget>' || source.replace(/<[^<>]+>/g, '').trim()) {
      throw Error(`${name}: expected a Widget with widget blocks`)
    }
    for (const [i, tag] of tags.slice(0, -1).entries()) {
      if (i && !/^<(Chart|MetricGrid|Metric|List)\s[^<>]*\/>$/.test(tag)) throw Error(`${name}: unsupported tag ${tag}`)
      const block = tag.match(/^<(\w+)/)![1]!
      const attrs = new Map<string, string>()
      const rest = tag.slice(block.length + 1, i ? -2 : -1).replace(
        /\s+(\w+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|\{(\d+)\}))?/g,
        (_, key, double, single, integer) => {
          if (!attributes[block]!.includes(key) || attrs.has(key)) throw Error(`${name}: invalid ${block} attribute ${key}`)
          attrs.set(key, double ?? single ?? integer ?? '')
          return ''
        },
      )
      if (rest.trim()) throw Error(`${name}: invalid widget attributes`)
      if (!i) {
        if (attrs.get('size') !== size) throw Error(`${name}: expected size ${size}`)
        const to = attrs.get('to')
        if (to && !checks.target({ route: to }) && !secureURL(to)) throw Error(`${name}: invalid target`)
        continue
      }
      const key = attrs.get('data')?.split('#')[0]
      if (!key || !Object.hasOwn(preview, key)) throw Error(`${name}: missing data ${key ?? ''} in preview.json`)
      const kind = block === 'Chart' ? 'chart' : block === 'List' ? 'rows' : 'metrics'
      if (kinds[key] && kinds[key] !== kind) throw Error(`${name}: conflicting kinds for ${key}`)
      kinds[key] = kind
      data.add(key.split('.')[0]!)
    }
    sources[size] = source
  }
  if (!Object.keys(sources).length) throw Error('missing widget markdown')
  for (const size of Object.values(input.place ?? {})) {
    if (typeof size === 'string' && !sources[size]) throw Error(`missing ${size}.md`)
  }
  const values = checks.publish({ values: preview }).values
  return { kinds, definition: { id, ...metadata, sources, data: [...data], preview: values } }
}

export default async function evaluate(input: {
  actions: Record<string, WidgetAction>
  kinds: Kinds
  data?: unknown
  file?: string
  ctx?: Ctx
  previous?: WidgetPublish['values']
  publish?: boolean
}) {
  const checks = validators(input.actions ?? {}, input.kinds)
  if (!input.file) return checks.publish(input.data)
  const widget: WidgetSpec = (await import(input.file)).default
  const collector = widget.collect!
  for (const name of collector.secrets ?? []) {
    if (!process.env[name]) throw Error(`missing collector environment variable ${name}`)
  }
  const ctx = { ...input.ctx!, sh: async (command: string) => (await promisify(exec)(command)).stdout }
  const result = await collector.run(ctx, { previous: input.previous ?? {} })
  return input.publish ? result : checks.publish(result)
}
