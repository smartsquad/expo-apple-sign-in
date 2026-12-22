import { createClient } from '@supabase/supabase-js'
import { buildSync } from 'esbuild'
import { initializeApp, deleteApp } from 'firebase/app'
import {
  connectAuthEmulator,
  getAuth,
  getAdditionalUserInfo,
  OAuthProvider,
  signInWithCredential,
  signOut,
} from 'firebase/auth'
import assert from 'node:assert/strict'
import { compileFunction } from 'node:vm'

const host = '127.0.0.1:9099'
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, host)
const app = initializeApp({ apiKey: 'demo-only', projectId: 'demo-expo-apple' })
const auth = getAuth(app)
connectAuthEmulator(auth, 'http://' + host, { disableWarnings: true })

// Use the installed adapters and replace only the phone's Apple authorization sheet.
const token = JSON.stringify({
  sub: 'returning',
  email: 'returning@example.test',
  email_verified: true,
})
let cancelled = false
const native = {
  isAvailable: () => true,
  async signIn() {
    if (cancelled) {
      throw Object.assign(new Error('Canceled'), { code: 'ERR_REQUEST_CANCELED' })
    }

    return { identityToken: token }
  },
}
const { outputFiles } = buildSync({
  stdin: {
    contents: `export * from 'expo-apple-sign-in/firebase'
      export * from 'expo-apple-sign-in/supabase'`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  conditions: ['react-native'],
  resolveExtensions: ['.native.ts', '.ts', '.js'],
  external: ['expo', 'react-native'],
  platform: 'node',
  format: 'cjs',
  write: false,
})
const providers = {}
const peers = {
  expo: { requireOptionalNativeModule: () => native },
  'react-native': { Platform: { OS: 'ios' } },
}
compileFunction(outputFiles[0].text, ['module', 'require'])(providers, (name) => peers[name])
const { signInWithFirebase, signInWithSupabase } = providers.exports

try {
  const login = () =>
    signInWithFirebase(({ providerId, token: idToken, rawNonce }) => {
      const credential = new OAuthProvider(providerId).credential({ idToken, rawNonce })

      return signInWithCredential(auth, credential)
    })
  let firstUser
  for (const isNew of [true, false]) {
    const { data } = await login()
    assert.equal(getAdditionalUserInfo(data).isNewUser, isNew)
    assert.equal(data.providerId, 'apple.com')
    firstUser ??= data.user.uid
    assert(data.user.uid === firstUser && auth.currentUser.uid === firstUser)
    await signOut(auth)
    assert.equal(auth.currentUser, null)
  }
  cancelled = true
  await assert.rejects(login, { code: 'ERR_REQUEST_CANCELED' })
  assert.equal(auth.currentUser, null)
  console.log(
    'Firebase Auth emulator passed first sign-in, returning user, sign-out and cancellation.'
  )
} finally {
  await deleteApp(app)
}

cancelled = false
let exchanges = 0
const supabase = createClient('https://supabase.invalid', 'demo-only', {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: {
    async fetch(url, options) {
      const { pathname, searchParams } = new URL(url)
      if (pathname === '/auth/v1/logout') {
        return new Response(null, { status: 204 })
      }
      assert.equal(pathname, '/auth/v1/token')
      assert.equal(searchParams.get('grant_type'), 'id_token')
      const body = JSON.parse(options.body)
      assert(body.provider === 'apple' && body.id_token === token && body.nonce === 'local-nonce')
      exchanges++

      return Response.json({
        access_token: 'local-session',
        refresh_token: 'local-refresh',
        token_type: 'bearer',
        expires_in: 3600,
        user: { id: 'returning' },
      })
    },
  },
})
for (let i = 0; i < 2; i++) {
  const { data } = await signInWithSupabase(supabase, { nonce: 'local-nonce' })
  assert.equal(data.error, null)
  assert.equal((await supabase.auth.getSession()).data.session.user.id, 'returning')
  assert.equal((await supabase.auth.signOut()).error, null)
  assert.equal((await supabase.auth.getSession()).data.session, null)
}
cancelled = true
await assert.rejects(signInWithSupabase(supabase), { code: 'ERR_REQUEST_CANCELED' })
assert.equal(exchanges, 2)
console.log('Supabase SDK passed two sign-in cycles and cancellation with a local HTTP stub.')
