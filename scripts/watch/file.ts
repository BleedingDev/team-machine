#!/usr/bin/env bun
import { closeSync, constants, fstatSync, openSync, readSync, statSync, watch, type FSWatcher, type Stats } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { StringDecoder } from 'node:string_decoder'

const [file, expression, ...extra] = process.argv.slice(2)
if (!file || extra.length) throw Error('usage: bun scripts/watch/file.ts <file> [pattern]')
const path = resolve(file)
const parent = dirname(path)
const directory = statSync(parent)
if (!directory.isDirectory()) throw Error(`${parent} must be a directory`)

// a leading inline flag group, as in pcre's (?i), becomes the javascript flags
const flags = expression === undefined ? null : /^\(\?([imsu]+)\)/.exec(expression)
const pattern =
  expression === undefined
    ? undefined
    : new RegExp(flags ? expression.slice(flags[0].length) : expression, flags?.[1])
const buffer = Buffer.allocUnsafe(64 * 1024)
let offset = 0
let last: Stats | undefined
let partial = ''
let decoder = new StringDecoder('utf8')

function matchingLine(pattern: RegExp) {
  let fd: number
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK)
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      last = undefined
      return
    }
    throw error
  }
  try {
    const current = fstatSync(fd)
    if (!current.isFile()) return
    if (
      !last || last.dev !== current.dev || last.ino !== current.ino || current.size < offset ||
      (current.size === offset && current.ctimeMs !== last.ctimeMs)
    ) {
      offset = 0
      partial = ''
      decoder = new StringDecoder('utf8')
    }
    last = current
    while (offset < current.size) {
      const bytes = readSync(fd, buffer, 0, Math.min(buffer.length, current.size - offset), offset)
      if (!bytes) break
      offset += bytes
      const lines = (partial + decoder.write(buffer.subarray(0, bytes))).split('\n')
      partial = lines.pop()!
      const match = lines.find((line) => pattern.test(line))
      if (match !== undefined) return match
    }
  } finally {
    closeSync(fd)
  }
}

await new Promise<void>((done, fail) => {
  const watchers: FSWatcher[] = []
  function close() {
    for (const watcher of watchers) watcher.close()
  }
  function onError(error: unknown) {
    close()
    fail(error)
  }
  function check() {
    try {
      const actual = statSync(parent, { throwIfNoEntry: false })
      if (!actual || actual.dev !== directory.dev || actual.ino !== directory.ino) {
        throw Error('watched parent directory disappeared or moved')
      }
      const match = pattern && matchingLine(pattern)
      if (pattern ? match !== undefined : statSync(path, { throwIfNoEntry: false })?.isFile()) {
        if (match !== undefined) console.log(match)
        close()
        done()
        return true
      }
      return false
    } catch (error) {
      onError(error)
      return true
    }
  }
  try {
    // directory events can follow a moved inode, so also watch its entry.
    for (const dir of new Set([parent, dirname(parent)])) {
      watchers.push(watch(dir, check).once('error', onError))
    }
    if (!check()) console.log(`watching file ${path}`)
  } catch (error) {
    onError(error)
  }
})
if (!pattern) console.log(`file ready ${path}`)
