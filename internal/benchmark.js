process.env.NODE_ENV = 'production'
const { transformSync } = require('@babel/core')
const assert = require('node:assert/strict')
const { Buffer } = require('node:buffer')
const { execFileSync } = require('node:child_process')
const { randomUUID, webcrypto } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { posix } = require('node:path')
const { compileFunction } = require('node:vm')

const args = process.argv.slice(2)
const checking = args.includes('--check')
const baseline = args.find((arg) => arg !== '--check') ?? 'v1.2.0'
const service = { clientId: 'example.app', redirectUri: 'https://example.test/return' }
const options = { state: 'opaque', nonce: 'b'.repeat(64) }
const claims = { sub: 'example', email: 'user@example.test', nonce: 'a'.repeat(64) }
const token =
  'sample.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.' + 'x'.repeat(342)
const body = new URLSearchParams({ id_token: token, state: options.state }).toString()
let observed
let scope
const native = {
  isAvailable: () => true,
  signIn: async () => {
    observed = 'native'

    return { identityToken: token, user: claims.sub, email: claims.email }
  },
}

globalThis.document = {}
globalThis.window = { location: new URL(service.redirectUri) }
globalThis.AppleID = {
  auth: {
    init(config) {
      scope = config.scope
    },
    signIn: async () => {
      observed = 'web'

      return { authorization: { id_token: token } }
    },
  },
}

// Both revisions use the same Babel preset and simulated transports. Only the local JS is timed.
function load(ref, os) {
  const modules = new Map([
    ['react-native', { Platform: { OS: os } }],
    ['react-native-web/dist/exports/Platform', { OS: 'web' }],
    ['expo', { requireOptionalNativeModule: () => null }],
  ])
  function read(name) {
    if (modules.has(name)) {
      return modules.get(name)
    }
    const filename =
      name === 'src/platform' ? name + (os === 'web' ? '.web.ts' : '.native.ts') : name + '.ts'
    const source = ref
      ? execFileSync('git', ['show', ref + ':' + filename], { encoding: 'utf8' })
      : readFileSync(filename, 'utf8')
    const { code } = transformSync(source, {
      filename,
      caller: {
        name: 'metro',
        platform: os,
        engine: os === 'web' ? undefined : 'hermes',
        isDev: false,
      },
      configFile: false,
      babelrc: false,
      presets: [['babel-preset-expo', { enableBabelRuntime: false }]],
    })
    const exports = {}
    modules.set(name, exports)
    const resolve = (id) => read(id.startsWith('.') ? posix.join(posix.dirname(name), id) : id)
    compileFunction(code, ['exports', 'require'], { filename })(exports, resolve)

    return exports
  }

  return { ...read('src/apple-auth'), ...read('src/nonce'), ...read('src/server') }
}

const pairs = {}
for (const os of ['ios', 'android', 'web']) {
  pairs[os] = [load(baseline, os), load(null, os)]
}
let checksum = 0

async function time(run, count, outcome) {
  const start = performance.now()
  if (outcome) {
    for (let i = 0; i < count; i++) {
      checksum += (await run()).type.length
    }
  } else {
    for (let i = 0; i < count; i++) {
      checksum += run()?.length ?? 0
    }
  }

  return ((performance.now() - start) * 1e6) / count
}

async function compare(label, count, setup, outcome, os = 'ios', minimum = 0.75) {
  const runs = pairs[os].map(setup)
  const samples = [[], []]
  for (const run of runs) {
    if (outcome) {
      observed = null
      scope = null
      const result = await run()
      assert.equal(result.type, outcome)
      assert.equal(observed, outcome === 'error' ? null : os === 'web' ? 'web' : 'native')
      if (os === 'web' && outcome === 'success') {
        assert.equal(scope, 'name email')
      }
      if (outcome === 'error') {
        assert.equal(result.code, os === 'web' ? 'ERR_NOT_CONFIGURED' : 'ERR_NOT_AVAILABLE')
      }
    }
    await time(run, Math.min(4000, count), outcome)
  }
  for (let round = 0; round < 9; round++) {
    for (const i of round % 2 ? [1, 0] : [0, 1]) {
      samples[i].push(await time(runs[i], count, outcome))
    }
  }
  const [before, after] = samples.map((values) => values.sort((a, b) => a - b)[4])
  console.log(
    label.padEnd(27),
    Math.round(before),
    Math.round(after),
    (before / after).toFixed(2) + 'x'
  )
  if (checking && before / after < minimum) {
    throw new Error(label + ' fell below ' + minimum + 'x the speed of ' + baseline)
  }
}

async function main() {
  console.log(process.version, process.arch, 'median ns/op', baseline, 'vs working tree')
  await compare(
    'Partial configuration',
    100000,
    (api) => () =>
      api.AppleAuth.configure({ clientId: undefined, redirectUri: service.redirectUri })
  )
  await compare('Nonce, 32 bytes', 12000, (api) => () => api.generateNonce())
  await compare('SHA-256, 64 bytes', 25000, (api) => () => api.sha256Hex(options.nonce))
  await compare('Server bridge', 12000, (api) => () => api.webRedirectBridgeDocument(body))
  for (const [label, os, config, linked, input, outcome, uuid] of [
    ['Web, missing config', 'web', { clientId: '', redirectUri: '' }, false, undefined, 'error'],
    ['iOS, missing module', 'ios', {}, false, undefined, 'error'],
    ['iOS, supplied nonce', 'ios', {}, true, options, 'success'],
    ['Web, loaded popup', 'web', service, false, options, 'success'],
    ['Android, Web Crypto', 'android', service, true, undefined, 'success'],
    ['Android, UUID fallback', 'android', service, true, undefined, 'success', true],
    // Stress the old quadratic duplicate scan separately from normal two-scope requests.
    ...[256, 2048, 8192].map((length) => [
      'Web, ' + length + ' grouped scopes',
      'web',
      service,
      false,
      { ...options, scopes: Array.from({ length }, (_, i) => (i < length / 2 ? 'name' : 'email')) },
      'success',
    ]),
  ]) {
    globalThis.expo = { modules: { ExpoAppleSignIn: linked ? native : null }, uuidv4: randomUUID }
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: uuid ? undefined : webcrypto,
    })
    await compare(
      label,
      input?.scopes ? Math.ceil(100000 / input.scopes.length) : outcome === 'error' ? 40000 : 6000,
      ({ AppleAuth }) => {
        AppleAuth.configure(config)

        return () => AppleAuth.request(input)
      },
      outcome,
      os,
      input?.scopes?.length === 8192 ? 25 : outcome === 'error' ? 5 : undefined
    )
  }
  assert.ok(checksum > 0)
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
