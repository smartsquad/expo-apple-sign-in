#!/bin/bash
set -euo pipefail

: "${JAVA_HOME:?Set JAVA_HOME to the JDK used by Gradle}"
: "${ANDROID_HOME:?Set ANDROID_HOME to the Android SDK directory}"
example/android/gradlew -p example/android \
  :expo-apple-sign-in:testDebugUnitTest :expo-apple-sign-in:bundleReleaseAar :expo:bundleReleaseAar "$@"

tmp=$(mktemp -d)
trap 'rm -f "$tmp/classes.jar" "$tmp/rules.pro" "$tmp/kept.jar" "$tmp/expo.jar" "$tmp/expected" "$tmp/actual"; rmdir "$tmp"' EXIT
aar=android/build/outputs/aar/expo-apple-sign-in-release.aar
unzip -p "$aar" classes.jar > "$tmp/classes.jar"
unzip -p "$aar" proguard.txt > "$tmp/rules.pro"
for namespace in expo.modules.applesignin io.github.expo.modules.v2 io.github.expo.kolibri; do
  grep -Fqx -- "-keep class $namespace.** { *; }" "$tmp/rules.pro"
done

# R8 is shrinking the library in isolation. Its host supplies Android, Expo and Kotlin.
echo '-dontwarn **' >> "$tmp/rules.pro"
r8=$(find "$ANDROID_HOME/build-tools" -name d8.jar | sort | tail -1)
"$JAVA_HOME/bin/java" -cp "$r8" com.android.tools.r8.R8 --release --classfile \
  --pg-conf "$tmp/rules.pro" --output "$tmp/kept.jar" "$tmp/classes.jar"
# Class names alone miss a field or trampoline that R8 removes from a surviving class.
member_inventory() {
  unzip -Z1 "$1" | sed -n 's|/|.|g; s/\.class$//p' |
    xargs "$JAVA_HOME/bin/javap" -classpath "$1" -p -s |
    awk '
      /{$/ { sub(/^.*(class|interface) /, ""); owner = $1; print owner }
      /^  [^ ]/ { sub(/[(;].*/, ""); member = $NF }
      /descriptor:/ { print owner, member, $2 }
    ' | sort
}
member_inventory "$tmp/classes.jar" > "$tmp/expected"
member_inventory "$tmp/kept.jar" > "$tmp/actual"
grep -q '^expo.modules.applesignin.ExpoAppleSignInModule signIn (' "$tmp/expected"
diff -u "$tmp/expected" "$tmp/actual"

# The Expo compiler plugin supplies the list. Legacy registration would create a second instance.
node -e 'require("node:assert/strict").equal(require("./expo-module.config.json").android?.modules, undefined)'
class=expo/modules/applesignin/ExpoAppleSignInModule
unzip -p example/node_modules/expo/android/build/outputs/aar/expo-release.aar classes.jar > "$tmp/expo.jar"
count=$("$JAVA_HOME/bin/javap" -classpath "$tmp/expo.jar" -c expo.modules.ExpoModulesV2ModuleList | grep -Fc "class $class")
test "$count" = 1
echo "Android release classes, members and Expo registration passed."
