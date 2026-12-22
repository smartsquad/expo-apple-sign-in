import { registerRootComponent } from 'expo'
import * as current from 'expo-apple-sign-in'
import { useEffect, useState } from 'react'
import { Platform, Text, View } from 'react-native'

import App from './App'
import * as previous from './baseline'

async function measure(run, count, asyncCall) {
  const start = performance.now()
  if (asyncCall) {
    for (let i = 0; i < count; i++) {
      await run()
    }
  } else {
    for (let i = 0; i < count; i++) {
      run()
    }
  }

  return ((performance.now() - start) * 1000) / count
}

async function compare() {
  if (!globalThis.HermesInternal || __DEV__) {
    throw new Error('Use a release build with Hermes enabled.')
  }
  const apis = [previous, current]
  for (const { AppleAuth, generateNonce } of apis) {
    if (!(await AppleAuth.isAvailable()) || generateNonce().length !== 64) {
      throw new Error('Check native linking and the random source.')
    }
  }
  const cases = [
    ['Configure', (api) => () => api.AppleAuth.configure({ webMode: 'auto' }), 10000],
    ['Nonce', (api) => () => api.generateNonce(), 1000],
    ['Available', (api) => () => api.AppleAuth.isAvailable(), 1000, true],
  ]
  if (Platform.OS === 'android' && apis.every((api) => !api.AppleAuth.isConfigured())) {
    cases.push(['Missing settings', (api) => () => api.AppleAuth.request(), 500, true])
  }
  const rows = ['Hermes, median µs per call', '1.2.0 / installed package']
  for (const [label, setup, count, asyncCall] of cases) {
    const runs = apis.map(setup)
    const samples = [[], []]
    for (let round = 0; round <= 9; round++) {
      for (const i of round % 2 ? [1, 0] : [0, 1]) {
        const value = await measure(runs[i], count, asyncCall)
        if (round > 0) {
          samples[i].push(value)
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    const medians = samples.map((values) => values.sort((a, b) => a - b)[4].toFixed(2))
    rows.push(label + ' ' + medians.join(' / '))
  }

  return rows.join('\n')
}

function Benchmark() {
  const [summary, setSummary] = useState('Measuring Hermes…')
  useEffect(() => {
    compare().then(setSummary, (error) => setSummary(error.message))
  }, [])

  return (
    <View style={{ flex: 1, paddingTop: 60 }}>
      <Text selectable style={{ textAlign: 'center' }}>
        {summary}
      </Text>
      <App />
    </View>
  )
}

registerRootComponent(Benchmark)
