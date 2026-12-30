import { transformFileSync } from '@babel/core'
import * as fc from 'fast-check'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, posix, resolve, win32 } from 'node:path'
import vm from 'node:vm'

import { toAppleCredential } from '../credential'

const pkg = require('../../package.json')
const read = (file: string) => readFileSync(file, 'utf8')

it('keeps the native package, both lockfiles, skill and release notes on the library version', () => {
  const { version } = pkg
  const lock = JSON.parse(read('package-lock.json'))
  const app = JSON.parse(read('example/package-lock.json'))
  expect(lock.version).toBe(version)
  expect(lock.packages[''].version).toBe(version)
  expect(app.packages['..'].version).toBe(version)
  expect(app.packages['..'].devDependencies).toEqual(pkg.devDependencies)
  expect(app.packages['..'].peerDependencies).toEqual(pkg.peerDependencies)
  expect(lock.packages[''].peerDependencies).toEqual(pkg.peerDependencies)
  const gradle = read('android/build.gradle')
  expect(gradle).toContain("version = '" + version + "'")
  expect(gradle).toContain('versionName "' + version + '"')
  expect(read('skills/expo-apple-sign-in/SKILL.md')).toContain('  version: "' + version + '"')
  expect(read('docs/reference/modules.md')).toContain('library version to `' + version + '`')
  const changelog = read('CHANGELOG.md')
  expect(changelog).toContain('## [' + version + '] - ')
  expect(changelog).toContain('/compare/v' + version + '...HEAD')
})

it('exports every provider function from the root', () => {
  const api = require('../index')
  for (const adapter of ['firebase', 'clerk', 'supabase']) {
    for (const [name, fn] of Object.entries(require('../adapters/' + adapter))) {
      expect(api[name]).toBe(fn)
    }
  }
})

it('keeps both native modules and their credential records aligned with JavaScript', () => {
  const credential = toAppleCredential({ identityToken: 'sample' }, 'raw')
  const fields = [...Object.keys(credential), ...Object.keys(credential.user)]
    .filter((key) => key !== 'id' && key !== 'nonce')
    .sort()
  const android = 'android/src/main/java/expo/modules/applesignin/'
  const [name] = require('../../expo-module.config.json').apple.modules
  expect(require('../../example/app.json').expo.plugins).toContain(pkg.name)
  for (const [module, record] of [
    [`ios/${name}.swift`, 'ios/AppleSignInRecords.swift'],
    [android + name + '.kt', android + 'Records.kt'],
  ]) {
    const source = read(module)
    expect(source).toContain('@ExpoModule("ExpoAppleSignIn")')
    const methods = Array.from(
      source.matchAll(/@JS\s+(?:@MainActor\s+|suspend )?(?:fun|func) (\w+)/g),
      (m) => m[1]
    )
    expect(methods.sort()).toEqual(['getCredentialState', 'isAvailable', 'signIn'])
    const body = read(record).split('AppleCredentialRecord')[1]
    const names = Array.from(body.matchAll(/\b(?:var|val) (\w+):/g), (m) => m[1])
    expect(names.sort()).toEqual(fields)
  }
})

it('keeps the linked example on the same overrides and React peers as the library', () => {
  const example = JSON.parse(read('example/package.json'))
  expect(example.overrides).toEqual(pkg.overrides)
  const { packages } = JSON.parse(read('package-lock.json'))
  for (const peer of ['react', 'react-dom', '@types/react']) {
    expect(pkg.overrides['@docsearch/react'][peer]).toBe('$' + peer)
    const installs = Object.keys(packages).filter((path) => path.endsWith('node_modules/' + peer))
    expect(installs).toEqual(['node_modules/' + peer])
    expect(packages[''].devDependencies[peer]).toBe(pkg.devDependencies[peer])
  }
})

it('resolves Expo from the app and applies the iOS plugin once, including from a sibling package', async () => {
  const source = transformFileSync('plugin/src/with-expo-apple-sign-in.ts', {
    configFile: false,
    babelrc: false,
    presets: [['babel-preset-expo', { enableBabelRuntime: false }]],
  })!.code!
  for (const dir of [resolve('plugin/build'), join(tmpdir(), 'sibling', 'plugin', 'build')]) {
    const local = createRequire(join(dir, 'index.js'))
    const load = Object.assign((id: string) => (id === '../../package.json' ? pkg : local(id)), {
      resolve: local.resolve,
    })
    const exports = {}
    vm.runInNewContext(source, { require: load, __dirname: dir, exports })
    const plugin = Reflect.get(exports, 'default')
    for (const existing of [undefined, false, true]) {
      const config = plugin({
        name: 'test',
        slug: 'test',
        _internal: { projectRoot: process.cwd() },
      })
      const { infoPlist, entitlements } = config.mods.ios
      expect(plugin(config).mods.ios.infoPlist).toBe(infoPlist)
      expect(config.ios?.usesAppleSignIn).toBeUndefined()
      const input = {
        ...config,
        modRequest: {},
        modResults: { other: true, CFBundleAllowMixedLocalizations: existing },
      }
      const plist = await infoPlist(input)
      expect(plist.modResults).toEqual({
        other: true,
        CFBundleAllowMixedLocalizations: existing ?? true,
      })
      const result = await entitlements({ ...input, modResults: { other: true } })
      expect(result.modResults).toEqual({
        other: true,
        'com.apple.developer.applesignin': ['Default'],
      })
    }
  }
})

it.each([posix, win32])(
  'resolves nested React Native dependencies and a single app React with $sep paths',
  (path) => {
    const resolver = {
      nodeModulesPaths: [] as string[],
      extraNodeModules: {} as Record<string, string>,
      blockList: [] as RegExp[],
    }
    const workspace = path.resolve('test (checkout)+')
    const project = path.join(workspace, 'example')
    vm.runInNewContext(read('example/metro.config.js'), {
      __dirname: project,
      module: {},
      require: (id: string) =>
        id === 'expo/metro-config' ? { getDefaultConfig: () => ({ resolver }) } : path,
    })
    const app = path.join(project, 'node_modules')
    for (const folder of ['agent-tools', '.stryker-tmp']) {
      expect(
        resolver.blockList.some((pattern) => pattern.test(path.join(workspace, folder, 'App.tsx')))
      ).toBe(true)
    }
    expect(resolver.nodeModulesPaths).toEqual([app, path.join(app, 'react-native', 'node_modules')])
    for (const peer of ['react', 'react-dom', 'react-native']) {
      expect(resolver.extraNodeModules[peer]).toBe(path.join(app, peer))
      for (const root of [app, path.join(workspace, 'node_modules')]) {
        expect(
          resolver.blockList.some((pattern) => pattern.test(path.join(root, peer, 'index.js')))
        ).toBe(root !== app)
      }
    }
  }
)

it('sends all named Android form values once and uses the last value of each name', async () => {
  const kotlin = read('android/src/main/java/expo/modules/applesignin/FormInterceptor.kt')
  const name = kotlin.match(/const val NAME = "(.*?)"/)![1]
  const script = new vm.Script(kotlin.match(/"""(.*?)"""/s)![1].replace('$NAME', name))
  const field = fc.record({
    name: fc.constantFrom('', 'user', 'code', 'state', 'id_token', 'error'),
    value: fc.string(),
  })
  await fc.assert(
    fc.property(fc.array(fc.array(field)), (groups) => {
      const send = jest.fn()
      script.runInNewContext({
        window: { [name]: { processFormData: send } },
        document: { forms: groups.map((elements) => ({ elements })) },
      })
      expect(send).toHaveBeenCalledTimes(1)
      const expected = groups
        .flat()
        .filter((e) => e.name)
        .map((e) => [e.name, e.value])
      expect(JSON.parse(send.mock.calls[0][0])).toEqual(Object.fromEntries(expected))
    })
  )
})

it('runs each build once and stops on a failed or unavailable compiler', () => {
  const script = new vm.Script(read('internal/module-scripts/build.js'))
  const targets = [resolve('build'), resolve('plugin/build')]
  for (const action of ['build', 'prepare', 'clean']) {
    expect(pkg.scripts[action]).toBe('node internal/module-scripts/build.js ' + action)
    for (const stop of [0, 1, 2]) {
      for (const status of [null, 1, 127]) {
        const calls: string[][] = []
        const removed: string[] = []
        const mocks = {
          'node:path': { join },
          'node:fs': { rmSync: (path: string) => removed.push(path) },
          'node:child_process': {
            spawnSync: (_cmd: string, args: string[]) => {
              calls.push(args)

              return calls.length === stop
                ? { status, error: status === null ? Error('missing') : undefined }
                : { status: 0 }
            },
          },
        }
        let exit = 0
        try {
          script.runInNewContext({
            __dirname: resolve('internal/module-scripts'),
            console: { error: jest.fn() },
            require: (id: keyof typeof mocks) => mocks[id],
            process: {
              argv: ['node', 'script', action],
              exit: (code: number) => {
                throw code
              },
            },
          })
        } catch (code) {
          exit = Number(code)
        }
        const count = action === 'clean' ? 0 : stop || 2
        expect(exit).toBe(stop && count ? (status ?? 1) : 0)
        expect(calls).toEqual([[], ['--build', 'plugin']].slice(0, count))
        expect(removed).toEqual(action === 'build' ? [] : targets.slice(0, count || 2))
      }
    }
  }
})

it('serves, builds and previews the same docs tree from the checkout root', () => {
  for (const action of ['dev', 'build', 'preview']) {
    expect(pkg.scripts['docs:' + action].split(' ').slice(0, 3)).toEqual([
      'vitepress',
      action,
      'docs',
    ])
  }
})
