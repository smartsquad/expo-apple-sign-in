import { requireOptionalNativeModule } from 'expo'

import type { TExpoAppleSignInNativeModule } from './types'

type TExpoModulesGlobal = {
  expo?: {
    modules?: Record<string, TExpoAppleSignInNativeModule | undefined>
  }
}

/** Returns the `ExpoAppleSignIn` native module, or null when the binary lacks it, as on web. */
export function getNativeAppleModule(): TExpoAppleSignInNativeModule | null {
  try {
    return (
      (globalThis as TExpoModulesGlobal).expo?.modules?.ExpoAppleSignIn ??
      requireOptionalNativeModule<TExpoAppleSignInNativeModule>('ExpoAppleSignIn')
    )
  } catch {
    // A native registry may exist before its host objects are ready.
    return null
  }
}
