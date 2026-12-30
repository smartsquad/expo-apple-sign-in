const assert = require('node:assert/strict')

const sdkBase = (major) => major + '.0.0'
const expoSpec = (major) => 'expo@^' + sdkBase(major) + '-0'

function sdkMatrix(versions) {
  return [59, 60].filter((major) => {
    const releases = versions.filter((version) => version.startsWith(major + '.'))
    if (major === 60 && !releases.length) return false
    assert(releases.length, 'Missing Expo SDK ' + major + ' on the registry.')

    // npm only admits prereleases of the exact major.minor.patch named in the range.
    const base = sdkBase(major)
    assert(
      releases.some((version) => !version.includes('-') || version.startsWith(base + '-')),
      `No Expo SDK ${major} build matches ${expoSpec(major)}. npm accepts stable ${major}.x releases and prereleases of ${base}.`
    )

    return true
  })
}

function appDependencies(names, expo, bundled, archive) {
  const dependencies = { expo, [archive.name]: 'file:./' + archive.filename }
  for (const name of names) {
    if (!(name in dependencies)) {
      assert(bundled[name], 'Expo ' + expo + ' does not specify a version of ' + name)
      dependencies[name] = bundled[name]
    }
  }

  return dependencies
}

module.exports = { sdkMatrix, expoSpec, appDependencies }
