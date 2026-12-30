#!/bin/bash
set -euo pipefail

manager=${1:?Pass pods or spm}
derived=${2:?Pass an absolute path for Xcode build products}
builtin cd ios
products="$derived/Build/Products/Debug-iphonesimulator"
case "$manager" in
  pods)
    # Expo resolves native packages from the working directory of pod install.
    pod install
    version=$(node -p "require('../node_modules/expo-apple-sign-in/package.json').version")
    grep -Fq "ExpoAppleSignIn ($version)" Podfile.lock
    project=(-workspace AppleSignInExample.xcworkspace)
    provider='Pods/Target Support Files/Pods-AppleSignInExample/ExpoModulesProvider.swift'
    artifact=ExpoAppleSignIn/libExpoAppleSignIn.a
    ;;
  spm)
    project=(-project AppleSignInExample.xcodeproj)
    provider=build/generated/autolinking/expo/ExpoModulesProvider.swift
    artifact=ExpoAppleSignIn.o
    ;;
  *) exit 2 ;;
esac

xcodebuild -quiet "${project[@]}" -scheme AppleSignInExample -configuration Debug \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$derived" \
  CODE_SIGNING_ALLOWED=NO SKIP_BUNDLING=1 build
test -s "$products/$artifact"
binary="$products/AppleSignInExample.app/AppleSignInExample"
test -x "$binary"
# Xcode can put the app's linked code in a debug dylib behind a launcher.
if [[ -f "$binary.debug.dylib" ]]; then
  binary="$binary.debug.dylib"
fi
otool -L "$binary" | grep -F 'AuthenticationServices.framework/AuthenticationServices'
# The package metadata can mention the class even when getModuleClasses omits it.
test "$(grep -Ec '[(]module: ([^[:space:]]+::)?ExpoAppleSignInModule[.]self,' "$provider")" = 1
plutil -convert json -o - AppleSignInExample/*.entitlements | node -e '
  const entitlements = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
  require("node:assert/strict").deepEqual(entitlements["com.apple.developer.applesignin"], ["Default"])
'
test "$(plutil -extract CFBundleAllowMixedLocalizations raw -o - "$products/AppleSignInExample.app/Info.plist")" = true
echo "iOS build, Expo registration and Sign in with Apple entitlement passed ($manager)."
