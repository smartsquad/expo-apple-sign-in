// The session uses the real Apple ID request. Only the presentation and callbacks need stand-ins.
final class UIWindow { var isKeyWindow = false }
final class UIWindowScene { var windows: [UIWindow] = [] }
@MainActor final class UIApplication {
  static let shared = UIApplication()
  var connectedScenes: [Any] = []
}
typealias ASPresentationAnchor = UIWindow
protocol ASAuthorizationControllerDelegate: AnyObject {}
protocol ASAuthorizationControllerPresentationContextProviding: AnyObject {}
@MainActor final class ASAuthorizationController {
  static var latest: ASAuthorizationController?
  let request: ASAuthorizationAppleIDRequest
  weak var delegate: ASAuthorizationControllerDelegate?
  weak var presentationContextProvider: ASAuthorizationControllerPresentationContextProviding?
  init(authorizationRequests: [ASAuthorizationAppleIDRequest]) { request = authorizationRequests[0] }
  func performRequests() { Self.latest = self }
}
struct ASAuthorization {
  typealias Scope = AuthenticationServices.ASAuthorization.Scope
  let credential: Any
}
struct ASAuthorizationAppleIDCredential {
  let identityToken: Data?
  let authorizationCode: Data?
  let user: String
  let email: String?
  let fullName: PersonNameComponents?
  let state: String?
  let realUserStatus: ASUserDetectionStatus
}

for raw in [Int.min, Int.max] + Array(-1...4096) {
  let expected: String
  switch raw {
  case 1001: expected = "ERR_REQUEST_CANCELED"
  case 1002: expected = "ERR_INVALID_RESPONSE"
  case 1003...1010: expected = "ERR_REQUEST_FAILED"
  default: expected = "ERR_REQUEST_UNKNOWN"
  }
  let native = NSError(domain: ASAuthorizationError.errorDomain, code: raw)
  let error = AppleSignInError.from(native)
  precondition(error.name == expected && error.code == expected && !error.message.isEmpty, "Unexpected mapping for \(raw)")
  precondition(AppleSignInError.from(NSError(domain: "unrelated", code: raw)).code == "ERR_REQUEST_UNKNOWN")
  if let code = ASAuthorizationError.Code(rawValue: raw) {
    precondition(AppleSignInError.from(ASAuthorizationError(code)).code == expected)
  }
}
for message in ["busy", "no window", "🍎"] {
  let error = AppleSignInError.failed(message)
  precondition(error.code == "ERR_REQUEST_FAILED" && error.message == message)
}
func checkScopes(_ values: [String]) {
  var options = SignInOptions()
  options.scopes = values
  var expected: [ASAuthorization.Scope] = []
  for value in values where ["name", "fullName", "email"].contains(value) {
    let scope: ASAuthorization.Scope = value == "email" ? .email : .fullName
    if !expected.contains(scope) { expected.append(scope) }
  }
  precondition(options.requestedScopes == expected)
  if values.count < 4 {
    for value in ["email", "fullName", "name", "unknown", ""] { checkScopes(values + [value]) }
  }
}
checkScopes([])

@MainActor
func exerciseSession() async {
  let session = AppleSignInSession.shared
  let options = SignInOptions(nonce: "digest", state: "opaque", scopes: ["name", "email", "fullName"])
  func expectFailure() async {
    do {
      _ = try await session.signIn(options: options)
      fatalError("A missing window or busy session must reject sign-in")
    } catch {
      precondition((error as? Exception)?.code == "ERR_REQUEST_FAILED")
    }
  }

  await expectFailure()
  let scene = UIWindowScene()
  UIApplication.shared.connectedScenes = [NSObject(), scene]
  let first = UIWindow(), key = UIWindow()
  scene.windows = [first, key]
  let text = "Renée 李 🍎"
  let statuses: [ASUserDetectionStatus] = [.unknown, .likelyReal, .unsupported]
  let tokens: [Data?] = [nil, Data(), Data([0xff]), Data(text.utf8)]
  let unknown = NSError(domain: "unrelated", code: 1001)
  var previous: ASAuthorizationController?

  for index in 0..<(2 * statuses.count * tokens.count) {
    key.isKeyWindow = index % 2 == 0
    let token = tokens[(index / 2) % tokens.count]
    let status = index / (2 * tokens.count)
    for outcome in ["first", "returning", "ERR_INVALID_RESPONSE", "ERR_REQUEST_CANCELED", "ERR_REQUEST_UNKNOWN"] {
      let firstApproval = outcome == "first"
      let code = firstApproval ? Data(text.utf8) : token
      let email = firstApproval ? "ada@example.test" : nil
      let state = firstApproval ? options.state : nil
      ASAuthorizationController.latest = nil
      let task = Task { @MainActor in try await session.signIn(options: options) }
      while ASAuthorizationController.latest == nil { await Task.yield() }
      let controller = ASAuthorizationController.latest!
      precondition(controller !== previous && controller.delegate === session)
      precondition(controller.presentationContextProvider === session)
      precondition(session.presentationAnchor(for: controller) === (key.isKeyWindow ? key : first))
      let request = controller.request
      precondition(request.state == options.state && request.nonce == options.nonce)
      precondition(request.requestedScopes == [.fullName, .email] && request.requestedOperation == .operationLogin)
      if let previous {
        session.authorizationController(controller: previous, didCompleteWithError: unknown)
        session.authorizationController(controller: previous, didCompleteWithAuthorization: ASAuthorization(credential: false))
      }
      await expectFailure()

      switch outcome {
      case "first", "returning":
        var name = PersonNameComponents()
        name.givenName = "Ada"
        name.familyName = "Lee"
        name.middleName = "B"
        name.namePrefix = "Dr"
        name.nameSuffix = "MD"
        name.nickname = "Ada"
        let credential = ASAuthorizationAppleIDCredential(
          identityToken: token, authorizationCode: code, user: "example",
          email: email, fullName: firstApproval ? name : nil, state: state, realUserStatus: statuses[status])
        session.authorizationController(controller: controller, didCompleteWithAuthorization: ASAuthorization(credential: credential))
      case "ERR_INVALID_RESPONSE":
        session.authorizationController(controller: controller, didCompleteWithAuthorization: ASAuthorization(credential: false))
      case "ERR_REQUEST_CANCELED":
        session.authorizationController(controller: controller, didCompleteWithError: ASAuthorizationError(.canceled))
      default:
        session.authorizationController(controller: controller, didCompleteWithError: unknown)
      }
      session.authorizationController(controller: controller, didCompleteWithError: unknown)
      do {
        let record = try await task.value
        precondition(!outcome.hasPrefix("ERR_") && record.user == "example" && record.email == email)
        precondition(record.state == state && record.authorizationCode == code.flatMap { String(data: $0, encoding: .utf8) })
        precondition(record.identityToken == token.flatMap { String(data: $0, encoding: .utf8) })
        let nameParts = [record.givenName, record.familyName, record.middleName, record.namePrefix, record.nameSuffix, record.nickname]
        let expectedName: [String?] = firstApproval ? ["Ada", "Lee", "B", "Dr", "MD", "Ada"] : Array(repeating: nil, count: 6)
        precondition(nameParts == expectedName)
        precondition(record.realUserStatus == ["unknown", "likelyReal", "unsupported"][status])
      } catch {
        precondition(outcome.hasPrefix("ERR_") && (error as? Exception)?.code == outcome)
      }
      let released = session.presentationAnchor(for: controller)
      precondition(released !== key && released !== first)
      previous = controller
    }
  }
}

DispatchQueue.global().asyncAfter(deadline: .now() + 15) { fatalError("Sign-in did not settle") }
await exerciseSession()
print("Apple authorization errors, scopes and session callbacks passed.")
