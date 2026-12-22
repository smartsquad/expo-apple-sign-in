const { getDefaultConfig } = require('expo/metro-config')
const path = require('path')

const projectRoot = __dirname
const workspaceRoot = path.resolve(projectRoot, '..')
const escape = (value) => value.replace(/[/\\^$*+?.()|[\]{}]/g, '\\$&')

const modules = path.join(projectRoot, 'node_modules')
const peers = ['react', 'react-dom', 'react-native']
const packages = [...peers, 'react-native-web', 'expo-modules-core', 'expo']

const config = getDefaultConfig(projectRoot)
config.watchFolders = [workspaceRoot]
config.resolver.nodeModulesPaths = [modules, path.join(modules, 'react-native/node_modules')]
config.resolver.disableHierarchicalLookup = true
config.resolver.unstable_enablePackageExports = true
config.resolver.extraNodeModules = {
  'expo-apple-sign-in': workspaceRoot,
  ...Object.fromEntries(packages.map((name) => [name, path.join(modules, name)])),
}
const excluded = [
  'agent-tools',
  '.stryker-tmp',
  ...peers.map((name) => path.join('node_modules', name)),
]
config.resolver.blockList = excluded.map(
  (dir) => new RegExp('^' + escape(path.join(workspaceRoot, dir) + path.sep))
)

module.exports = config
