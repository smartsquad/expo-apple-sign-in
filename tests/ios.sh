#!/bin/bash
set -euo pipefail

modules="${EXPO_APP:-.}/node_modules"
sources="${EXPO_APP:+$modules/expo-apple-sign-in/}ios"
core="$modules/expo-modules-core/ios"
if [[ -d "$core/ExpoModulesCore" ]]; then
  core="$core/ExpoModulesCore"
fi

# Load the installed Expo exception implementation and test the session without the iOS UI or record macro.
{
  cat "$modules/expo-modules-jsi/apple/Sources/ExpoModulesJSI/Protocols/JavaScriptThrowable.swift"
  cat "$core"/Core/Exceptions/{CodedError,ChainableException,ExceptionOrigin,Exception}.swift
  sed '/^import ExpoModulesCore$/d; /^@Record$/d; /^import UIKit$/d' "$sources"/{AppleSignInExceptions,AppleSignInRecords,AppleSignInSession}.swift
  cat tests/ios.swift
} | xcrun swift -
