import {
  AppleAuth,
  AppleButton,
  useAppleAuth,
  type AppleButtonProps,
  type AppleCredential,
} from 'expo-apple-sign-in'
import { signInWithClerk } from 'expo-apple-sign-in/clerk'
import { signInWithFirebase, toFirebaseAppleCredential } from 'expo-apple-sign-in/firebase'
import { handleAppleWebRedirect } from 'expo-apple-sign-in/server'
import { signInWithSupabase } from 'expo-apple-sign-in/supabase'
import type { ComponentProps } from 'react'

const button: AppleButtonProps = { onSuccess: toFirebaseAppleCredential }

export const props: ComponentProps<typeof AppleButton> = button
export const signIn: () => Promise<AppleCredential> = AppleAuth.signIn
export const useSignIn: () => { credential: AppleCredential | null } = useAppleAuth
export const POST: (request: Request) => Promise<Response> = handleAppleWebRedirect
export const providers = { signInWithClerk, signInWithFirebase, signInWithSupabase }
