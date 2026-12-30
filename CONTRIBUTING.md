# CONTRIBUTING

Read [CONVENTIONS.md](./CONVENTIONS.md) before changing the library. [AGENTS.md](./AGENTS.md) has the instructions for coding agents.

## Before you start

Work on `develop`. Releases and GitHub Pages use `main`. Use Node 24 with npm 11 to match package validation and publishing. The browser, mutation and native jobs also exercise Node 22. If you use Node 22 locally, choose 22.22.3 or later and use npm 11. With npm 10, `npm ls` can report the parent’s DocSearch React peers as invalid when it follows the example’s local link.

Install the library and the example from the repository root. Each has a lockfile. The example links the parent package, so install the root first.

```bash
npm install
npm install --prefix example
```

Run `npm run deps:check` to check both dependency trees against Expo SDK 58. To try updates within the declared version ranges, run `npm run deps:update` and review the two lockfiles. The command also runs the compatibility checks. When you change a version in a manifest, keep the library and example in sync and update the [requirements table](./docs/getting-started/requirements.md) if the selected versions change.

You can also run **validate** from GitHub Actions with `refresh_dependencies` selected. The workflow tests the updates and saves a patch for review. It leaves the branch untouched.

Keep `overrides` identical in both manifests. When npm follows the example's local link, it checks the library's development tools against the example's overrides. The Node 22 runners use npm 10. For `glob` and `minimatch`, include the installed major version in the override key too. Otherwise `npm ci` on those runners looks for older versions that the lockfile no longer contains.

When an upstream package accepts a patched version, remove the corresponding override from both files and rerun `npm run deps:check`. CI checks both lockfiles for high and critical advisories.

## Test another Expo SDK

Build the library first. Each command below installs the npm archive in a fresh copy of the example under `agent-tools/sdk-compat`. It takes React, React Native and the other runtime dependencies from the selected Expo package. Your checkout keeps its SDK 58 lockfiles.

```bash
npm run build
npm run test:sdk -- 59
```

The default check validates dependencies, typechecks the app and the library sources in the archive, then exports bundles for iOS, Android and web. Add a platform to run the corresponding [browser](#browser-tests) or [native](#native-tests-and-proofs) tests. The iOS commands need a Mac with Swift 6.3 or later.

| Command | What it checks |
| --- | --- |
| `npm run test:sdk -- 59 web` | Chromium runs the example and sends sample form posts to the local callback. |
| `npm run test:sdk -- 59 android` | Metro exports all three bundles. Gradle runs the Android tests and builds release archives for the R8 and registration checks. |
| `npm run test:sdk -- 59 ios` | Xcode builds an unsigned simulator app with Swift Package Manager. |
| `npm run test:sdk -- 59 pods` | Xcode builds the same app with CocoaPods. |

Use an exact version such as `59.0.5` to reproduce a failure. Both iOS checks run the Swift callbacks and verify that the app links `AuthenticationServices`, registers the module and includes the entitlement and localization setting. The test removes its temporary app when it finishes.

Run `npm run --silent test:sdk -- --matrix` to see the versions that npm can resolve for CI. On pull requests, pushes to `main` and manual runs, **validate** checks SDK 59 and adds SDK 60 when a matching package appears on npm. An explicit `npm run test:sdk -- 60` fails if npm can't resolve SDK 60. Tag builds keep the release checks on the locked SDK 58 dependencies.

For example, `^60.0.0-0` accepts `60.0.0-canary.1` and stable releases like `60.0.1`. It excludes `60.0.1-canary.1` because [npm matches prereleases by their full version number](https://github.com/npm/node-semver#prerelease-tags). If all SDK 60 previews fall outside the range, CI warns you and still tests SDK 59. If SDK 59 itself has no matching build, the check fails.

## Verify

The [verification notes](./VERIFICATION.md) map past fixes to tests and explain which assumptions the proofs make. From the repository root, run the checks that apply to your change.

```bash
npm test -- --runInBand --coverage
npm audit --audit-level=high
npm audit --prefix example --audit-level=high
npm run lint -- --max-warnings 0
npm run typecheck
npm run build
npx --no-install tsc --noEmit -p example
npm run test:package
npm run docs:build
```

Jest runs the generated cases, React tests, distribution checks and executable guide examples. Coverage measures the library under `src/`. Always await or return `fc.assert`, even when the property is synchronous. When fast-check finds a failing input, save the seed, path and smallest failing example so you can reproduce it.

### Check the package a user installs

Run `npm run test:package` after the build. It packs the library, installs the archive in a temporary app and checks the files, types, config plugin and callback handler. It also bundles every entry point and checks the size of the main bundle for each platform. An app linked through `file:..` can still work when the archive is missing a file.

To test the provider adapters as well, run `npm run test:providers` in place of `test:package`. Leave port `9099` free. The command downloads the test SDKs and runs Firebase Auth on the loopback interface. Supabase uses its JavaScript client with local HTTP responses. Both use a simulated Apple sheet, so you need no Apple or provider account. Jest covers the Clerk transfer with simulated SDK replies.

Both commands accept an existing output directory after `--`. For example, `npm run test:providers -- "$PWD/agent-tools"` keeps the exact archive that passed. Choose a directory without an archive of the same name.

### Check for regressions

Run `npm run test:mutations` to see whether a change to the sign-in logic would make a test fail. Stryker saves the details in `reports/mutation/mutation.json`. Investigate surviving changes even when the score clears the 95% threshold. A changed expression can still produce the same result for every input.

For a timing comparison, fetch the `v1.2.0` tag and run `npm run test:performance` on an idle machine. The [measurements](./VERIFICATION.md) explain the thresholds and which calls use simulated replies. To compare both versions under Hermes, follow the [example instructions](./example/README.md#measure-the-library-with-hermes).

### Browser tests

Build the library first. The exported example imports `expo-apple-sign-in/server` from `build/`. Install Chromium once, then run the browser tests.

```bash
npx @e2e-dev/web install chromium
npm run test:e2e
```

The runner starts Metro on port `43180`, serves the exported example on `43181` and previews the production docs on `43173`. Leave those ports free. The tests submit sample forms to the local callback and need no Apple account. To run one group, use `npm run test:e2e:example` or `npm run test:e2e:docs`.

While editing the guides, use `npm run docs:dev` at [localhost](http://127.0.0.1:43173/). For the example interface, run `npm run example:web`. To sign in with a real device or browser, follow the [local testing guide](https://exsi.smartsquad.io/guides/local-testing.html).

### Native tests and proofs

On macOS with Xcode, `npm run test:ios` exercises the Swift session with simulated sheet callbacks. To build the example, run `npx expo prebuild --platform ios --no-install` from `example/`, then run `pod install` inside `example/ios`.

The working directory matters. Expo resolves packages from there, so starting CocoaPods at the repository root can produce a working app that never loads the sign-in module. Check for `ExpoAppleSignIn` in `Podfile.lock` and `ExpoAppleSignInModule.self` in the generated `ExpoModulesProvider.swift`.

For Android, set `ANDROID_HOME` and `JAVA_HOME`. Install JDK 21 for Robolectric’s API 37 tests. If `example/android` is missing, run `npx expo prebuild --platform android` from `example/`. From the root, run `npm run test:android` to test the activity, build the release archives and check R8 and Expo registration.

With `z3` on your path, run `npm run test:invariants`. The script fails if a model has a counterexample or the solver returns an inconclusive answer.

## Release

1. Set the package version with `npm version <x.y.z> --no-git-tag-version`. Refresh the example’s reference to the parent package with `npm install --prefix example --package-lock-only --ignore-scripts`.
2. Set `version` and `versionName` in `android/build.gradle`, `metadata.version` in `skills/expo-apple-sign-in/SKILL.md` and the library version in `docs/reference/modules.md`. The podspec reads the version from `package.json`.
3. Move the `[Unreleased]` entries in `CHANGELOG.md` under a new `## [x.y.z] - YYYY-MM-DD` heading and update the compare links.
4. Review `git status --short` for missing source or test files. Run the checks above, including the provider, browser and native tests, and inspect the archive.
5. Commit as `chore: release x.y.z` and merge into `main`. Tag the commit on `main` as `vx.y.z` and push the tag.

The `release` workflow checks the tag against `package.json` and waits for validation and the browser tests. The publish job downloads the same archive the provider tests installed. Only that job uses the `npm` environment and requests an identity token for trusted publishing.

## Git

- Subject only, lowercase English, form `type: summary`.
- No commit body and no `Co-authored-by` trailers.
- Update `CHANGELOG.md` `[Unreleased]` in the same commit when behaviour or docs change.

## License

Contributions are MIT. Copyright holder: Smart Squad Srl.
