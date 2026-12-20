import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { iosFramework } from './ios-v3-build'

// serves the app's JS to a Dev build made with `ios:build:v3 --dev --dev-server
// <url>`: edits reach the simulator on reload, with no native build
const { values } = parseArgs({ options: { port: { type: 'string' } } })
if (!values.port) throw new Error('--port <claimed port> is required')
const framework = await iosFramework(true)
const gui = resolve(import.meta.dirname, '..')
execFileSync(process.execPath, [
  '--no-env-file',
  join(framework, 'packages/peach-engine/core-abi/ios/dev-server.ts'),
  '--root', gui,
  '--platform', 'ios',
  '--cache', join(gui, 'node_modules/.cache/ios-dev-server'),
  '--port', values.port,
], {
  env: { ...process.env, ONE_V3_ROOT: framework, TM_IOS_DEV_SIMULATOR: '1', TM_IOS_DIRECT_INSTALL: '0' },
  stdio: 'inherit',
})
