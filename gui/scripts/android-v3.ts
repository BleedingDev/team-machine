import { execFileSync, spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { ensureGuiNativeInstall } from './ensure-gui-native-install'
import { enterHeavyWindow } from './heavy-window'
import { oneFramework } from './ios-v3-build'
import { buildReleaseNotesEnvironment } from './ota-release-notes'

// builds the Android APK from the One checkout in ONE_V3_ROOT, engine included.
// usage: bun scripts/android-v3.ts [--out <dir>] [--unsigned]
const { values } = parseArgs({
  args: process.argv.slice(2),
  options: { out: { type: 'string', default: 'dist/android' }, unsigned: { type: 'boolean', default: false } },
})
const gui = resolve(import.meta.dirname, '..')
enterHeavyWindow()
const framework = await oneFramework(false)
await (await import(pathToFileURL(join(framework, 'scripts/ops/one-v3-release/host-bun.ts')).href)).enterOneBun()
ensureGuiNativeInstall(gui)
const git = (args: string[]) => execFileSync('git', args, { cwd: gui, encoding: 'utf8' }).trim()
const hasGit = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: gui }).status === 0
execFileSync(
  process.execPath,
  [
    '--no-env-file',
    join(framework, 'packages/one-v3/src/build/android/androidRelease.ts'),
    '--root', gui,
    '--out', resolve(values.out),
    ...(values.unsigned ? ['--unsigned'] : []),
  ],
  {
    stdio: 'inherit',
    env: { ...process.env, ...(hasGit ? buildReleaseNotesEnvironment(git, git(['rev-parse', 'HEAD'])) : null), ONE_V3_ROOT: framework },
  },
)
