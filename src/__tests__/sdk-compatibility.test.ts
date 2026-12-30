import * as fc from 'fast-check'

const { dependencies } = require('../../example/package.json')
const { sdkMatrix, appDependencies } = require('../../internal/sdk-versions')
const archive = { name: 'expo-apple-sign-in', filename: 'package.tgz' }

it('only adds SDK 60 when its own package exists, regardless of publication order', () => {
  const unrelated = fc.integer({ min: 1, max: 100 }).filter((major) => major !== 60)
  const preview = fc.constantFrom(
    '60.0.0-canary-build',
    '60.0.0-preview.1',
    '60.0.1-canary-build',
    '60.0.0',
    '60.1.4'
  )

  return fc.assert(
    fc.property(fc.array(unrelated), preview, (majors, release) => {
      const other = majors.map((major) => major + '.0.0')
      const registry = ['59.0.5', ...other, '59.0.0-canary-build', '61.0.0']
      expect(sdkMatrix(registry)).toEqual([59])
      expect(sdkMatrix([release, ...registry, release])).toEqual([59, 60])
    })
  )
})

it('does not skip the SDK 59 job if registry metadata is incomplete', () => {
  expect(() => sdkMatrix(['58.1.4', '60.0.0'])).toThrow('SDK 59')
})

it('uses the target SDK for every runtime dependency and never falls back to the linked example', () => {
  const names = Object.keys(dependencies)
  const peers = names.filter((name) => name !== 'expo' && name !== archive.name)

  return fc.assert(
    fc.property(
      fc.array(fc.nat(), { minLength: peers.length, maxLength: peers.length }),
      (patches) => {
        const bundled = Object.fromEntries(peers.map((name, i) => [name, '1.0.' + patches[i]]))
        const result = appDependencies(names, '59.0.5', bundled, archive)
        expect(result).toEqual({ ...bundled, expo: '59.0.5', [archive.name]: 'file:./package.tgz' })
        for (const missing of peers) {
          const incomplete = { ...bundled, [missing]: undefined }
          expect(() => appDependencies(names, '59.0.5', incomplete, archive)).toThrow(missing)
        }
      }
    )
  )
})
