import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

import { createFixture, npm, pack } from './package-fixture.mjs'
import { appDependencies, expoSpec, sdkMatrix } from './sdk-versions.js'

const [target, platform = 'export'] = process.argv.slice(2)
const read = (file) => JSON.parse(readFileSync(file, 'utf8'))

if (target === '--matrix') {
  const published = JSON.parse(npm('.', 'view', 'expo', 'versions', '--json'))
  const majors = sdkMatrix(published, (reason) => {
    // Keep the matrix on stdout valid JSON even when an optional SDK has no matching build.
    console.warn(process.env.GITHUB_ACTIONS ? '::warning::' + reason : reason)
  })
  // Pin all runners to the same archive even if a new beta ships between jobs.
  const versions = majors.map((major) => {
    const [expo] = JSON.parse(npm('.', 'pack', expoSpec(major), '--dry-run', '--json'))

    return expo.version
  })
  console.log(JSON.stringify(versions))
  process.exit(0)
}

assert.match(
  target ?? '',
  /^(58|59|60)(\.\d+\.\d+(-[\w.-]+)?)?$/,
  'Expected an Expo SDK or exact version.'
)
assert(
  ['export', 'web', 'android', 'ios', 'pods'].includes(platform),
  'Expected export, web, android, ios or pods.'
)
const major = target.split('.')[0]
const app = createFixture('expo-' + major, 'sdk-compat')
const modules = join(app, 'node_modules')
const env = { ...process.env, CI: '1', EXPO_APP: app, EXPO_NO_DOTENV: '1', EXPO_NO_TELEMETRY: '1' }

function run(command, ...args) {
  execFileSync(command, args, { cwd: app, env, stdio: 'inherit' })
}

function install() {
  const expo = pack(app, major === target ? expoSpec(major) : 'expo@' + target)
  assert.equal(expo.version.split('.')[0], major)
  const bundled = JSON.parse(
    execFileSync('tar', ['-xOzf', expo.filename, 'package/bundledNativeModules.json'], { cwd: app })
  )
  const archive = pack(app)
  const { name, main, scripts, dependencies, devDependencies } = read('example/package.json')
  const pkg = {
    name,
    private: true,
    main,
    scripts,
    dependencies: appDependencies(Object.keys(dependencies), expo.version, bundled, archive),
    devDependencies,
  }
  const config = read('example/app.json')
  if (major !== '58') {
    config.expo.ios.useCocoaPods = platform === 'pods'
  }
  writeFileSync(join(app, 'package.json'), JSON.stringify(pkg, null, 2))
  writeFileSync(join(app, 'app.json'), JSON.stringify(config, null, 2))
  // Package exports give TypeScript declarations, while Metro compiles the original sources.
  const tsconfig = read('example/tsconfig.json')
  tsconfig.files = [
    main,
    'App.tsx',
    'consumer.ts',
    ...archive.files
      .filter(({ path }) => /^src\/.*\.tsx?$/.test(path))
      .map(({ path }) => 'node_modules/' + archive.name + '/' + path),
  ]
  writeFileSync(join(app, 'tsconfig.json'), JSON.stringify(tsconfig, null, 2))
  // The example's Metro config maps the library to the checkout, bypassing the installed archive.
  for (const file of [main, 'App.tsx']) {
    copyFileSync(join('example', file), join(app, file))
  }
  copyFileSync('tests/consumer.ts', join(app, 'consumer.ts'))
  if (platform === 'web') {
    cpSync('example/scripts/serve-web.mjs', join(app, 'scripts/serve-web.mjs'))
  }
  console.log('Testing ' + archive.filename + ' with Expo ' + expo.version + ' in ' + app)
  npm(app, 'install')
  npm(app, 'ls', '--all')
  const library = join(modules, archive.name)
  const load = createRequire(join(library, 'package.json'))
  for (const peer of ['expo', 'expo-modules-core', 'react', 'react-native']) {
    assert.equal(load.resolve(peer + '/package.json'), join(modules, peer, 'package.json'))
  }
  assert.equal(load('expo/package.json').version, expo.version)
  assert.equal(load('expo-modules-core/package.json').version.split('.')[0], major)
  assert.equal(read(join(library, 'package.json')).version, archive.version)

  return library
}

try {
  const library = install()
  const expo = join(modules, 'expo/bin/cli')
  run(process.execPath, expo, 'install', '--check')
  run(process.execPath, join(modules, 'typescript/bin/tsc'), '--noEmit')
  if (platform === 'export' || platform === 'android') {
    run(process.execPath, expo, 'export', '--platform', 'all', '--max-workers', '2')
  }
  if (platform === 'web') {
    execFileSync(process.execPath, [process.env.npm_execpath, 'run', 'test:e2e:example'], {
      env,
      stdio: 'inherit',
    })
  } else if (platform === 'android') {
    // The archive ships production sources only. Run the repository tests on those sources.
    cpSync('android/src/test', join(library, 'android/src/test'), { recursive: true })
    run(process.execPath, expo, 'prebuild', '--platform', 'android', '--no-install')
    execFileSync('bash', ['tests/android.sh', '--no-daemon', '--max-workers=2'], {
      env,
      stdio: 'inherit',
    })
  } else if (platform !== 'export') {
    execFileSync('bash', ['tests/ios.sh'], { env, stdio: 'inherit' })
    run(process.execPath, expo, 'prebuild', '--platform', 'ios', '--no-install')
    const manager = platform === 'pods' || major === '58' ? 'pods' : 'spm'
    run('bash', resolve('tests/ios-build.sh'), manager, join(app, 'derived'))
  }
} finally {
  rmSync(app, { recursive: true, force: true })
}
