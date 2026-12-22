import { toAppleCredential } from '../credential'
import { isCancelledResponse, isErrorResponse, isSuccessResponse } from '../responses'
import type { TAppleAuthResponse } from '../types'

it('selects exactly one guard for each possible result', () => {
  const responses: TAppleAuthResponse[] = [
    { type: 'success', data: toAppleCredential({ identityToken: 't' }, 'n') },
    { type: 'cancelled' },
    { type: 'error', code: 'ERR_REQUEST_FAILED', message: 'x' },
  ]
  const guards = [isSuccessResponse, isCancelledResponse, isErrorResponse]
  for (const [i, response] of responses.entries()) {
    for (const [j, guard] of guards.entries()) {
      expect(guard(response)).toBe(i === j)
    }
  }
})
