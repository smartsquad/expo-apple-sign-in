import type { TAppleButtonStyle, TAppleButtonType } from './types'

export const APPLE_BUTTON_HEIGHT = 48
export const EButtonLabels: Record<TAppleButtonType, string> = {
  signIn: 'Sign in with Apple',
  continue: 'Continue with Apple',
  signUp: 'Sign up with Apple',
}

type TAppearance = {
  background: string
  foreground: string
  outline: boolean
  markSize: number
  fontSize: number
}

/** Shared with the docs playground. Each renderer supplies its own hairline width. */
export function buttonAppearance(style: TAppleButtonStyle, height: number): TAppearance {
  const black = style === 'black'

  return {
    background: black ? '#000000' : '#ffffff',
    foreground: black ? '#ffffff' : '#000000',
    outline: style === 'whiteOutline',
    markSize: Math.round(height * 0.38),
    fontSize: height >= 52 ? 19 : 17,
  }
}
