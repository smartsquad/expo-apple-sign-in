import { AppleAuth } from '../apple-auth'
import { AppleAuthError, EAppleAuthErrorCode } from '../errors'
import type { TAppleCredential, TAppleSignInOptions } from '../types'

export async function providerCredential(
  provider: 'Clerk' | 'Firebase' | 'Supabase',
  options?: TAppleSignInOptions
): Promise<TAppleCredential> {
  const credential = await AppleAuth.signIn(options)
  if (!credential.identityToken?.trim()) {
    throw new AppleAuthError(
      EAppleAuthErrorCode.MissingIdentityToken,
      `Cannot exchange Apple credentials with ${provider} without an identity token.`
    )
  }

  return credential
}
