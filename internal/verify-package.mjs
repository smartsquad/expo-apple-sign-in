import { buildSync } from 'esbuild'
import * as fc from 'fast-check'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { constants, copyFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { createFixture, npm, pack } from './package-fixture.mjs'

const require = createRequire(import.meta.url)
const pkg = require('../package.json')
const args = process.argv.slice(2)
const providers = args.includes('--providers')
const destination = args.find((arg) => arg !== '--providers')
const app = createFixture('consumer')

function checkFiles(files) {
  const paths = new Set(files.map(({ path }) => path))
  const built = new Set()
  function expectFile(path) {
    assert(paths.has(path.replace(/^\.\//, '')), 'Missing from the tarball: ' + path)
  }
  for (const key of ['main', 'types', 'react-native', 'source']) {
    expectFile(pkg[key])
  }
  for (const entry of Object.values(pkg.exports)) {
    for (const path of typeof entry === 'string' ? [entry] : Object.values(entry)) {
      expectFile(path)
    }
  }
  for (const file of [
    'README.md',
    'LICENSE',
    'Package.swift',
    'expo-module.config.json',
    'android/build.gradle',
    'android/proguard-rules.pro',
  ]) {
    expectFile(file)
  }
  for (const dir of ['src', 'plugin/src', 'ios', 'android/src/main']) {
    const sources = readdirSync(dir, { recursive: true }).filter(
      (file) => /\.(tsx?|png|swift|podspec|kt|xml)$/.test(file) && !file.includes('__tests__')
    )
    assert(sources.length > 0, 'No source files in ' + dir)
    for (const file of sources) {
      const path = dir + '/' + file.replaceAll('\\', '/')
      expectFile(path)
      if (/\.tsx?$/.test(path)) {
        const output = path.replace('src/', 'build/').replace(/\.tsx?$/, '')
        built.add(output)
        expectFile(output + '.js')
        expectFile(output + '.d.ts')
      }
    }
  }
  for (const path of paths) {
    if (/^(plugin\/)?build\//.test(path)) {
      assert(built.has(path.replace(/\.(js|d\.ts)(\.map)?$/, '')), 'Unexpected build file: ' + path)
    }
    assert.doesNotMatch(
      path,
      /__tests__|\.test\.|android\/(build|\.gradle|src\/(androidTest|test))\//
    )
  }
}

function checkBundle(condition, limit) {
  const web = condition === 'browser'
  const suffix = web ? '.web' : '.native'
  const entries = Object.keys(pkg.exports).filter((key) => typeof pkg.exports[key] !== 'string')
  const { metafile, outputFiles } = buildSync({
    absWorkingDir: app,
    entryPoints: entries.map((key) => pkg.name + key.slice(1)),
    platform: 'neutral',
    conditions: [condition],
    resolveExtensions: [suffix + '.ts', suffix + '.tsx', '.ts', '.tsx', '.js'],
    jsx: 'automatic',
    external: Object.keys(pkg.peerDependencies),
    bundle: true,
    format: 'esm',
    minify: true,
    metafile: true,
    write: false,
    outdir: 'dist',
  })
  const main = Object.entries(metafile.outputs).find(([, output]) =>
    output.entryPoint.endsWith('/' + pkg.exports['.'][condition].slice(2))
  )
  assert(main, 'Did not bundle the ' + condition + ' entry')
  const [path, { inputs, bytes }] = main
  const paths = Object.keys(inputs)
  if (condition !== 'default') {
    assert.equal(
      paths.some((file) => file.endsWith('/native-module.ts')),
      !web
    )
    assert.equal(
      paths.some((file) => file.endsWith('/web/sdk.ts')),
      web
    )
    assert.equal(
      paths.some((file) => file.endsWith('/server.ts')),
      web
    )
  }
  assert.equal(outputFiles.length, entries.length)
  console.log(condition + ' ' + path + ': ' + bytes + ' bytes')
  assert(bytes <= limit, condition + ' exceeded its ' + limit + '-byte budget')
}

function checkExpoPeer(range) {
  // Use the same semver implementation as the npm CLI that installed the archive.
  const { satisfies } = createRequire(process.env.npm_execpath)('semver')
  fc.assert(
    fc.property(
      fc.nat(100),
      fc.nat(100),
      fc.constantFrom('canary-', 'beta.', 'rc.'),
      (minor, patch, tag) => {
        for (const major of [57, 58, 59, 60]) {
          assert.equal(satisfies(major + '.' + minor + '.' + patch, range), major >= 58)
          assert.equal(
            satisfies(major + '.0.0-' + tag + patch, range),
            major === 59 || major === 60
          )
        }
      }
    )
  )
}

async function checkConsumer() {
  const load = createRequire(join(app, 'index.js'))
  const installed = join(app, 'node_modules', pkg.name)
  assert.equal(load.resolve(pkg.name + '/package.json'), join(installed, 'package.json'))
  const manifest = load(pkg.name + '/package.json')
  assert.equal(manifest.version, pkg.version)
  checkExpoPeer(manifest.peerDependencies.expo)
  const plugin = load(pkg.name + '/app.plugin').default
  assert.equal(plugin, load(pkg.name + '/app.plugin.js').default)
  const config = plugin({ name: 'Test', slug: 'test', _internal: { projectRoot: app } })
  const mod = await config.mods.ios.entitlements({ ...config, modRequest: {}, modResults: {} })
  assert.deepEqual(mod.modResults['com.apple.developer.applesignin'], ['Default'])
  const { handleAppleWebRedirect } = await import(pathToFileURL(load.resolve(pkg.name + '/server')))
  const request = new Request('https://example.test/callback', {
    method: 'POST',
    body: 'state=test',
  })
  const response = await handleAppleWebRedirect(request)
  assert.equal(response.status, 200)
  assert.match(await response.text(), /"state":"test"/)
  copyFileSync('tests/consumer.ts', join(app, 'consumer.ts'))
  execFileSync(
    process.execPath,
    [
      require.resolve('typescript/bin/tsc'),
      '--ignoreConfig',
      '--noEmit',
      '--strict',
      '--skipLibCheck',
      '--module',
      'preserve',
      '--target',
      'es2022',
      'consumer.ts',
    ],
    { cwd: app, stdio: 'inherit' }
  )
  checkBundle('react-native', 15500)
  checkBundle('browser', 20000)
  checkBundle('default', 20000)
}

function checkProviders() {
  copyFileSync('internal/fixtures/provider-sessions.mjs', join(app, 'provider-sessions.mjs'))
  const emulators = { auth: { host: '127.0.0.1', port: 9099 }, ui: { enabled: false } }
  writeFileSync(join(app, 'firebase.json'), JSON.stringify({ emulators }))
  execFileSync(
    process.execPath,
    [
      'node_modules/firebase-tools/lib/bin/firebase.js',
      'emulators:exec',
      '--only',
      'auth',
      '--project',
      'demo-expo-apple',
      'node provider-sessions.mjs',
    ],
    {
      cwd: app,
      stdio: 'inherit',
      env: { HOME: app, PATH: process.env.PATH, CI: '1', FIREBASE_CLI_DISABLE_UPDATE_CHECK: '1' },
    }
  )
}

try {
  const archive = pack(app)
  checkFiles(archive.files)
  const path = join(app, archive.filename)
  writeFileSync(join(app, 'package.json'), '{"private":true}')
  // Only the optional provider suite needs registry access. The peer dependencies live in the checkout.
  const extras = providers
    ? ['firebase@13.5.1', 'firebase-tools@16.0.1', '@supabase/supabase-js@2.121.0']
    : ['--offline']
  npm(app, 'install', '--legacy-peer-deps', '--no-save', path, ...extras)
  await checkConsumer()
  if (providers) {
    checkProviders()
  }
  if (destination) {
    copyFileSync(path, join(destination, archive.filename), constants.COPYFILE_EXCL)
  }
  console.log(
    archive.filename + ' passed (' + archive.entryCount + ' files, ' + archive.size + ' bytes)'
  )
} finally {
  rmSync(app, { recursive: true, force: true })
}
