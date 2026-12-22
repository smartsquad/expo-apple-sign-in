import type { ConfigPlugin } from 'expo/config-plugins'

const pkg: { name: string; version: string } = require('../../package.json')

/**
 * Resolve Expo from the consuming app first. A symlinked library can live outside
 * the app's node_modules tree, with no Expo installation of its own.
 */
const withExpoAppleSignIn: ConfigPlugin = (config) => {
  const plugins = require.resolve('expo/config-plugins', {
    paths: [config._internal?.projectRoot ?? process.cwd(), __dirname],
  })
  const { createRunOncePlugin, withEntitlementsPlist, withInfoPlist } = require(
    plugins
  ) as typeof import('expo/config-plugins')

  const apply: ConfigPlugin = (app) => {
    const entitled = withEntitlementsPlist(app, (mod) => {
      mod.modResults['com.apple.developer.applesignin'] = ['Default']

      return mod
    })

    return withInfoPlist(entitled, (mod) => {
      mod.modResults.CFBundleAllowMixedLocalizations ??= true

      return mod
    })
  }

  return createRunOncePlugin(apply, pkg.name, pkg.version)(config)
}

export default withExpoAppleSignIn
