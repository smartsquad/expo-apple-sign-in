const assert = require('node:assert/strict')

// npm resolves eligible versions later. Don't silently skip a new major if only canaries exist.
function sdkMatrix(versions) {
  const majors = new Set(versions.map((version) => version.split('.')[0]))
  assert(majors.has('59'), 'Missing Expo SDK 59 on the registry.')

  return majors.has('60') ? [59, 60] : [59]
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

module.exports = { sdkMatrix, appDependencies }
