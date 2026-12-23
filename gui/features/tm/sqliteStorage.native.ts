import { One } from 'one'
import { Database } from 'one/database'

export function sqliteDirectory() {
  return new One.FileSystem.Directory(One.FileSystem.Paths.document, 'SQLite')
}

export async function openSQLiteDatabaseAsync(filename: string) {
  const directory = sqliteDirectory()
  await One.FileSystem.makeDirectory(directory.uri)
  const file = new One.FileSystem.File(directory, filename)
  const path = decodeURIComponent(file.uri.replace(/^file:\/\//, ''))
  return One.platform === 'ios' ? Database.openAsync(path) : new Database(path)
}
