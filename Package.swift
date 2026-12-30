// swift-tools-version: 6.2
import PackageDescription

let package = Package(
  name: "expo-apple-sign-in",
  platforms: [.iOS("16.4"), .tvOS("16.4")],
  products: [
    .library(name: "ExpoAppleSignIn", targets: ["ExpoAppleSignIn"])
  ],
  dependencies: [
    // Expo places its generated headers next to the module during prebuild.
    .package(path: "../ExpoModulesCoreHeaders")
  ],
  targets: [
    .target(
      name: "ExpoAppleSignIn",
      dependencies: [
        .product(name: "ExpoModulesCoreHeaders", package: "ExpoModulesCoreHeaders")
      ],
      path: "ios",
      exclude: ["ExpoAppleSignIn.podspec"],
      linkerSettings: [.linkedFramework("AuthenticationServices")]
    )
  ],
  swiftLanguageModes: [.v5]
)
