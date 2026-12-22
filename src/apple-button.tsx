import { useCallback, useRef, useState, type ReactNode } from 'react'
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native'

import { AppleAuth } from './apple-auth'
import { AppleLogo } from './apple-logo'
import { APPLE_BUTTON_HEIGHT, EButtonLabels, buttonAppearance } from './button-appearance'
import { isCancelledError, normalizeAppleError, type AppleAuthError } from './errors'
import type { TAppleButtonStyle, TAppleButtonType, TAppleCredential } from './types'
import { useWebRedirectReplay } from './use-apple-auth'

/**
 * Props for {@link AppleButton}. Other `Pressable` props, such as `testID`, pass through to the
 * underlying `Pressable`. `accessibilityLabel` defaults to the visible label.
 */
export interface IAppleButtonProps extends Omit<
  PressableProps,
  'onPress' | 'style' | 'disabled' | 'children'
> {
  /** Custom press handler. When set, the button does not call `AppleAuth.signIn()`. */
  onPress?: () => void
  /** Called with the credential after a successful sign-in. */
  onSuccess?: (credential: TAppleCredential) => void
  /** Called with the normalized error when sign-in fails. Not called on cancel. */
  onError?: (error: AppleAuthError) => void
  /** Called when the user cancels sign-in. */
  onCancel?: () => void
  /** Button colors. Default: `'black'`. */
  buttonStyle?: TAppleButtonStyle
  /** Selects the HIG label. Default: `'signIn'`. */
  buttonType?: TAppleButtonType
  /** Overrides the HIG label derived from `buttonType`. */
  label?: string
  /** Default: `8`. */
  cornerRadius?: number
  /** Default: {@link APPLE_BUTTON_HEIGHT}. */
  height?: number
  /** Default: `'100%'`. */
  width?: number | `${number}%`
  /** Disables and dims the button. Default: `false`. */
  disabled?: boolean
  /** Applied after the built-in button styles. */
  style?: StyleProp<ViewStyle>
  /** Applied after the built-in label styles. */
  textStyle?: StyleProp<TextStyle>
  /**
   * Fully custom content. The official mark + label are skipped.
   * Use this, or `useAppleAuth`, when the default HIG button is not what you want.
   */
  children?: ReactNode
}

/** Alias of {@link IAppleButtonProps}. */
export type AppleButtonProps = IAppleButtonProps

export { APPLE_BUTTON_HEIGHT }

/**
 * Sign in with Apple button with the HIG labels and colors on iOS, Android, and web. Pressing it
 * runs `AppleAuth.signIn()`, shows a spinner while it runs, and reports the outcome through
 * `onSuccess`, `onCancel`, or `onError`. Passing `onPress` replaces the built-in sign-in. After a
 * web redirect, the first mounted button or hook handles the result. A disabled button still
 * delivers this result. Mount it when your provider is ready.
 */
export function AppleButton({
  onPress,
  onSuccess,
  onError,
  onCancel,
  buttonStyle = 'black',
  buttonType = 'signIn',
  label,
  cornerRadius = 8,
  height = APPLE_BUTTON_HEIGHT,
  width = '100%',
  disabled = false,
  style,
  textStyle,
  children,
  accessibilityLabel,
  accessibilityState,
  ...rest
}: IAppleButtonProps) {
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const { background, foreground, outline, markSize, fontSize } = buttonAppearance(
    buttonStyle,
    height
  )
  const inactive = disabled || busy
  const title = label ?? EButtonLabels[buttonType]

  const runSignIn = useCallback(async () => {
    if (onPress) {
      return onPress()
    }
    // A second press can arrive before React commits the disabled state.
    if (inFlight.current) {
      return
    }
    inFlight.current = true
    setBusy(true)
    try {
      const credential = await AppleAuth.signIn()
      onSuccess?.(credential)
    } catch (error) {
      const normalized = normalizeAppleError(error)
      if (isCancelledError(normalized)) {
        onCancel?.()
        return
      }
      onError?.(normalized)
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }, [onCancel, onError, onPress, onSuccess])

  useWebRedirectReplay(runSignIn)

  return (
    <Pressable
      {...rest}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ ...accessibilityState, disabled: inactive, busy }}
      disabled={inactive}
      onPress={inactive ? undefined : runSignIn}
      style={({ pressed }) => [
        styles.base,
        {
          height,
          width,
          borderRadius: cornerRadius,
          backgroundColor: background,
          borderColor: '#000000',
          borderWidth: outline ? StyleSheet.hairlineWidth * 2 : 0,
          opacity: disabled ? 0.5 : pressed ? 0.86 : 1,
        },
        style,
      ]}>
      {children ? (
        children
      ) : (
        <View style={styles.row}>
          {busy ? (
            <ActivityIndicator color={foreground} size="small" />
          ) : (
            <AppleLogo color={foreground} size={markSize} />
          )}
          <Text
            numberOfLines={1}
            style={[styles.label, { color: foreground, fontSize }, textStyle]}>
            {title}
          </Text>
        </View>
      )}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 200,
    paddingHorizontal: 16,
    ...Platform.select({
      web: { cursor: 'pointer', userSelect: 'none' } as ViewStyle,
      default: {},
    }),
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  label: {
    fontWeight: '600',
    letterSpacing: -0.2,
    ...Platform.select({
      web: { wordSpacing: 1 } as TextStyle,
      default: {},
    }),
  },
})
