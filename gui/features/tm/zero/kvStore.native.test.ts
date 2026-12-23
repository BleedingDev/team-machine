import { expect, mock, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = await mkdtemp(join(tmpdir(), 'tm-android-sqlite-'))

class Path {
  readonly uri: string
  constructor(parent: Path, name: string) {
    this.uri = new URL(name, `${parent.uri}/`).href
  }
}

mock.module('one', () => ({
  One: {
    platform: 'android',
    FileSystem: {
      Directory: Path,
      File: Path,
      Paths: { document: { uri: pathToFileURL(root).href } },
      makeDirectory: (uri: string) => mkdir(fileURLToPath(uri), { recursive: true }),
    },
  },
}))
// One on Android exports Bun's synchronous SQLite implementation.
mock.module('one/database', () => ({ Database }))
const { createKVStore } = await import('./kvStore.native')

test('Android sync store persists the cookie and batched chat rows across restart', async () => {
  const name = 'android-chat-sync'
  const keys = Array.from({ length: 70 }, (_, index) => `chat-${index}`)
  try {
    const first = createKVStore().create(name)
    const write = await first.write()
    await write.put('cookie', 'v1')
    for (const key of keys) await write.put(key, { name: key })
    await write.commit()
    write.release()
    await first.close()

    const reopened = createKVStore().create(name)
    const read = await reopened.read()
    expect(await read.get('cookie')).toBe('v1')
    expect(await Promise.all(keys.map(key => read.get(key)))).toEqual(keys.map(name => ({ name })))
    expect(await read.has('missing')).toBe(false)
    read.release()
    await reopened.close()
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})
