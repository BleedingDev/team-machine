// a launch that dies before the app has run for a few seconds leaves its count
// behind. after two in a row, the next launch drops the sync replica and the
// session cache, which both refill from the mac, so saved state cannot keep
// the app from starting.
import { One } from 'one'
import { clearSessionCache } from './sessionCache'

const STARTED_LAUNCHES = 2
const SETTLED_MS = 10_000

const file = new One.FileSystem.File(One.FileSystem.Paths.document, 'launch-attempts')
const attempts = file.exists ? Number(file.textSync()) || 0 : 0
if (attempts >= STARTED_LAUNCHES) {
  console.warn(`[team-machine] ${attempts} launches ended early; clearing local sync state`)
  // zeroClientLive removes the replica files before zero opens them.
  new One.FileSystem.File(One.FileSystem.Paths.document, 'zero-reset-pending').create({ overwrite: true })
  void clearSessionCache()
}
file.writeSync(String(attempts >= STARTED_LAUNCHES ? 1 : attempts + 1))
setTimeout(() => {
  void file.write('0').catch((error) => console.warn('[team-machine] launch count reset failed', error))
}, SETTLED_MS)
