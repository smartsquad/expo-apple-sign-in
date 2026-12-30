import * as fc from 'fast-check'

const { dependencies } = require('../../example/package.json')
const { sdkMatrix, appDependencies } = require('../../internal/sdk-versions')
const archive = { name: 'expo-apple-sign-in', filename: 'package.tgz' }

it('adds an eligible SDK 60 build once, regardless of publication order', () => {
  const unrelated = fc.integer({ min: 1, max: 100 }).filter((major) => major !== 60)
  const preview = fc.constantFrom('60.0.0-canary-build', '60.0.0-preview.1', '60.0.0', '60.1.4')

  return fc.assert(
    fc.property(fc.array(unrelated), preview, (majors, release) => {
      const other = majors.map((major) => major + '.0.0')
      const registry = ['59.0.5', ...other, '59.0.0-canary-build', '61.0.0']
      expect(sdkMatrix(registry)).toEqual([59])
      expect(sdkMatrix([release, ...registry, '60.0.1-canary-build', release])).toEqual([59, 60])
    })
  )
})

it('keeps the SDK 59 checks running when only incompatible SDK 60 previews exist', () => {
  return fc.assert(
    fc.property(fc.nat({ max: 100 }), fc.integer({ min: 1, max: 100 }), (minor, patch) => {
      const previews = (major: number) => [
        `${major}.${minor}.${patch}-canary-build`,
        `${major}.${patch}.0-beta.1`,
      ]
      const warn = jest.fn()
      const releases = ['59.0.7', ...previews(60)]
      expect(sdkMatrix(releases, warn)).toEqual([59])
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('No Expo SDK 60 build matches expo@^60.0.0-0')
      )
      expect(sdkMatrix([...releases, '60.0.0-preview.1'], warn)).toEqual([59, 60])
      expect(sdkMatrix([`60.${minor}.${patch}`, ...releases], warn)).toEqual([59, 60])
      expect(warn).toHaveBeenCalledTimes(1)
      expect(() => sdkMatrix([...previews(59), '60.0.0'])).toThrow(
        'No Expo SDK 59 build matches expo@^59.0.0-0'
      )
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
