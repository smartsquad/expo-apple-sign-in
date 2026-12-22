import AuthenticationServices
import ExpoModulesCore

enum AppleSignInError {
  private static func make(_ code: String, _ message: String) -> Exception {
    Exception(name: code, description: message, code: code)
  }

  static func failed(_ message: String = "The authorization attempt failed") -> Exception {
    make("ERR_REQUEST_FAILED", message)
  }

  static func from(_ error: Error) -> Exception {
    // The delegate can pass an NSError that fails the Swift ASAuthorizationError cast.
    let native = error as NSError
    guard native.domain == ASAuthorizationError.errorDomain else {
      return authorization(.unknown)
    }
    return authorization(ASAuthorizationError.Code(rawValue: native.code) ?? .unknown)
  }

  static func authorization(_ code: ASAuthorizationError.Code) -> Exception {
    switch code {
    case .canceled:
      return make("ERR_REQUEST_CANCELED", "The user canceled the authorization attempt")
    case .invalidResponse:
      return make("ERR_INVALID_RESPONSE", "The authorization request received an invalid response")
    case .failed, .notHandled:
      return failed()
    #if !os(tvOS)
    case .notInteractive:
      return failed()
    #endif
    #if compiler(>=6)
    case .matchedExcludedCredential:
      return failed()
    #endif
    #if compiler(>=6.0.3)
    case .credentialImport, .credentialExport:
      return failed()
    #endif
    #if compiler(>=6.2)
    case .preferSignInWithApple, .deviceNotConfiguredForPasskeyCreation:
      return failed()
    #endif
    case .unknown:
      break
    @unknown default:
      break
    }

    return make("ERR_REQUEST_UNKNOWN", "The authorization attempt failed for an unknown reason")
  }
}
