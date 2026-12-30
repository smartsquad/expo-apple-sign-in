package expo.modules.applesignin

import android.app.Application
import android.content.Intent
import java.util.UUID
import java.util.concurrent.atomic.AtomicReference
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred

object AppleSignInCoordinator {
  const val EXTRA_REQUEST_ID = "expo.modules.applesignin.REQUEST_ID"
  const val EXTRA_CLIENT_ID = "expo.modules.applesignin.CLIENT_ID"
  const val EXTRA_REDIRECT_URI = "expo.modules.applesignin.REDIRECT_URI"
  const val EXTRA_NONCE = "expo.modules.applesignin.NONCE"
  const val EXTRA_STATE = "expo.modules.applesignin.STATE"
  const val EXTRA_SCOPES = "expo.modules.applesignin.SCOPES"

  private class Request {
    val id = UUID.randomUUID().toString()
    val result = CompletableDeferred<AppleCredentialRecord>()
  }

  private val pending = AtomicReference<Request?>()

  /**
   * Starts [AppleSignInActivity] and suspends until it reports a result.
   *
   * Throws [AppleAuthNativeError] with `ERR_NOT_CONFIGURED` when `clientId` or `redirectUri` is missing,
   * and with `ERR_REQUEST_FAILED` when no application context is available or a request is already in
   * progress. The activity can also fail the request with `ERR_REQUEST_CANCELED` or `ERR_INVALID_RESPONSE`.
   */
  suspend fun signIn(options: SignInOptions): AppleCredentialRecord {
    val clientId = options.clientId
      ?: throw AppleAuthNativeError(
        "ERR_NOT_CONFIGURED",
        "AppleAuth.configure({ clientId, redirectUri }) is required on Android. clientId is the Apple Services ID."
      )
    val redirectUri = options.redirectUri
      ?: throw AppleAuthNativeError(
        "ERR_NOT_CONFIGURED",
        "AppleAuth.configure({ redirectUri }) is required on Android."
      )

    val application = currentApplication()
      ?: throw AppleAuthNativeError("ERR_REQUEST_FAILED", "No Android application context is available.")

    return awaitResult { id ->
      application.startActivity(Intent(application, AppleSignInActivity::class.java).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        putExtra(EXTRA_REQUEST_ID, id)
        putExtra(EXTRA_CLIENT_ID, clientId)
        putExtra(EXTRA_REDIRECT_URI, redirectUri)
        putExtra(EXTRA_NONCE, options.nonce)
        putExtra(EXTRA_STATE, options.state ?: id)
        putExtra(EXTRA_SCOPES, appleScopes(options.scopes))
      })
    }
  }

  internal fun appleScopes(scopes: List<String>): String =
    scopes.map { if (it == "fullName") "name" else it }.distinct().joinToString(" ")

  internal suspend fun awaitResult(launch: (String) -> Unit): AppleCredentialRecord {
    val request = Request()
    if (!pending.compareAndSet(null, request)) {
      throw AppleAuthNativeError("ERR_REQUEST_FAILED", "A Sign in with Apple request is already in progress.")
    }
    try {
      try {
        launch(request.id)
      } catch (error: RuntimeException) {
        throw AppleAuthNativeError("ERR_REQUEST_FAILED", "Could not open the Apple sign-in activity.", error)
      }
      return request.result.await()
    } finally {
      if (pending.compareAndSet(request, null)) {
        request.result.cancel()
      }
    }
  }

  internal fun onCancellation(id: String?, dismiss: () -> Unit): Boolean {
    val request = pending.get()?.takeIf { it.id == id } ?: return false
    // Cancellation can race with onCreate. A completed deferred invokes the handler immediately.
    request.result.invokeOnCompletion { cause ->
      if (cause is CancellationException) dismiss()
    }
    return request.result.isActive
  }

  internal fun finish(id: String?, result: Result<AppleCredentialRecord>) {
    // A late callback from an old activity must never settle a new sign-in.
    val request = pending.get() ?: return
    if (request.id == id && pending.compareAndSet(request, null)) {
      result.fold(request.result::complete, request.result::completeExceptionally)
    }
  }

  /** Modules 2.0 `ExpoContext` exposes no Android `Context`, so the `Application` comes from `ActivityThread`. */
  private fun currentApplication(): Application? {
    return try {
      val activityThread = Class.forName("android.app.ActivityThread")
      activityThread.getMethod("currentApplication").invoke(null) as? Application
    } catch (_: Throwable) {
      null
    }
  }
}
