#!/bin/bash
set -euo pipefail

# Load the installed Expo exception implementation and test the session without the iOS UI or record macro.
{
  cat node_modules/expo-modules-jsi/apple/Sources/ExpoModulesJSI/Protocols/JavaScriptThrowable.swift
  cat node_modules/expo-modules-core/ios/Core/Exceptions/{CodedError,ChainableException,ExceptionOrigin,Exception}.swift
  sed '/^import ExpoModulesCore$/d; /^@Record$/d; /^import UIKit$/d' ios/{AppleSignInExceptions,AppleSignInRecords,AppleSignInSession}.swift
  cat tests/ios.swift
} | xcrun swift -
