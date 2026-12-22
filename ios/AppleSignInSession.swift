import AuthenticationServices
import ExpoModulesCore
import UIKit

@MainActor
final class AppleSignInSession: NSObject, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
  static let shared = AppleSignInSession()

  private var continuation: CheckedContinuation<AppleCredentialRecord, Error>?
  private var controller: ASAuthorizationController?
  private var presentationWindow: UIWindow?

  func signIn(options: SignInOptions) async throws -> AppleCredentialRecord {
    try await withCheckedThrowingContinuation { continuation in
      if self.continuation != nil {
        continuation.resume(throwing: AppleSignInError.failed("A Sign in with Apple request is already in progress"))
        return
      }
      self.continuation = continuation
      self.start(options: options)
    }
  }

  private func start(options: SignInOptions) {
    guard let window = Self.keyWindow() else {
      finish(.failure(AppleSignInError.failed("Couldn't present Sign in with Apple because no active window is available")))
      return
    }
    presentationWindow = window

    let request = ASAuthorizationAppleIDProvider().createRequest()
    request.requestedScopes = options.requestedScopes
    request.requestedOperation = .operationLogin
    request.nonce = options.nonce
    request.state = options.state

    let controller = ASAuthorizationController(authorizationRequests: [request])
    controller.delegate = self
    controller.presentationContextProvider = self
    self.controller = controller
    controller.performRequests()
  }

  func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
    guard controller === self.controller else { return }
    guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential else {
      finish(.failure(AppleSignInError.authorization(.invalidResponse)))
      return
    }

    var record = AppleCredentialRecord()
    record.identityToken = string(from: credential.identityToken)
    record.authorizationCode = string(from: credential.authorizationCode)
    record.user = credential.user
    record.email = credential.email
    record.givenName = credential.fullName?.givenName
    record.familyName = credential.fullName?.familyName
    record.middleName = credential.fullName?.middleName
    record.namePrefix = credential.fullName?.namePrefix
    record.nameSuffix = credential.fullName?.nameSuffix
    record.nickname = credential.fullName?.nickname
    record.state = credential.state
    record.realUserStatus = realUserStatus(credential.realUserStatus)
    finish(.success(record))
  }

  func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
    guard controller === self.controller else { return }
    finish(.failure(AppleSignInError.from(error)))
  }

  func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
    presentationWindow ?? UIWindow()
  }

  private func finish(_ result: Result<AppleCredentialRecord, Error>) {
    let pending = continuation
    continuation = nil
    controller = nil
    presentationWindow = nil
    pending?.resume(with: result)
  }

  private func string(from data: Data?) -> String? {
    guard let data else {
      return nil
    }
    return String(data: data, encoding: .utf8)
  }

  private func realUserStatus(_ status: ASUserDetectionStatus) -> String {
    switch status {
    case .likelyReal:
      return "likelyReal"
    case .unsupported:
      return "unsupported"
    default:
      return "unknown"
    }
  }

  private static func keyWindow() -> UIWindow? {
    let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap { $0.windows }
    return windows.first(where: { $0.isKeyWindow }) ?? windows.first
  }
}
