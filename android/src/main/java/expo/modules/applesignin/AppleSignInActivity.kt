package expo.modules.applesignin

import android.annotation.SuppressLint
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ImageButton
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

/**
 * Full-screen activity that loads the Apple authorize page in a WebView, intercepts the `form_post`
 * redirect, and reports the outcome to [AppleSignInCoordinator].
 *
 * Fails with `ERR_NOT_CONFIGURED` when the Services ID or redirect URI extra is missing, and passes on
 * the `ERR_INVALID_RESPONSE` and `ERR_REQUEST_CANCELED` results of [FormInterceptor]. Cancels with
 * `ERR_REQUEST_CANCELED` when the user taps the close button, presses back, or the activity is destroyed
 * before a result arrives.
 */
class AppleSignInActivity : AppCompatActivity() {
  private val mainHandler = Handler(Looper.getMainLooper())
  private var finished = false
  private lateinit var redirectUri: Uri
  private lateinit var webView: WebView

  @SuppressLint("SetJavaScriptEnabled")
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)

    val id = intent.getStringExtra(AppleSignInCoordinator.EXTRA_REQUEST_ID)
    val active = AppleSignInCoordinator.onCancellation(id) {
      mainHandler.post { finishSignIn() }
    }
    if (!active) {
      finishSignIn()
      return
    }

    val clientId = intent.getStringExtra(AppleSignInCoordinator.EXTRA_CLIENT_ID)
    val redirect = intent.getStringExtra(AppleSignInCoordinator.EXTRA_REDIRECT_URI)
    val nonce = intent.getStringExtra(AppleSignInCoordinator.EXTRA_NONCE)
    val state = intent.getStringExtra(AppleSignInCoordinator.EXTRA_STATE) ?: "state"
    val scopes = intent.getStringExtra(AppleSignInCoordinator.EXTRA_SCOPES).orEmpty().ifBlank { "name email" }

    if (clientId.isNullOrBlank() || redirect.isNullOrBlank()) {
      finishSignIn(Result.failure(AppleAuthNativeError("ERR_NOT_CONFIGURED", "Missing Apple Services ID or redirect URI.")))
      return
    }

    redirectUri = Uri.parse(redirect)

    val authorize = Uri.parse("https://appleid.apple.com/auth/authorize").buildUpon().apply {
      appendQueryParameter("client_id", clientId)
      appendQueryParameter("redirect_uri", redirect)
      appendQueryParameter("response_type", "code id_token")
      appendQueryParameter("response_mode", "form_post")
      appendQueryParameter("scope", scopes)
      appendQueryParameter("state", state)
      if (!nonce.isNullOrBlank()) {
        appendQueryParameter("nonce", nonce)
      }
    }.build()

    webView = WebView(this).apply {
      settings.javaScriptEnabled = true
      settings.javaScriptCanOpenWindowsAutomatically = true
      settings.domStorageEnabled = true
      setBackgroundColor(Color.WHITE)
    }

    val interceptor = FormInterceptor(state) { result ->
      mainHandler.post { finishSignIn(result) }
    }
    webView.addJavascriptInterface(interceptor, FormInterceptor.NAME)
    webView.webViewClient = object : WebViewClient() {
      override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
        if (request?.method == "POST" && request.url.matchesRedirect(redirectUri)) {
          mainHandler.post {
            if (!finished) {
              view?.stopLoading()
              view?.evaluateJavascript(FormInterceptor.JS_TO_INJECT, null)
            }
          }
        }
        return super.shouldInterceptRequest(view, request)
      }
    }
    webView.loadUrl(authorize.toString())

    val root = FrameLayout(this).apply {
      setBackgroundColor(Color.WHITE)
      addView(webView, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    }

    val close = ImageButton(this).apply {
      setImageResource(android.R.drawable.ic_menu_close_clear_cancel)
      setBackgroundColor(Color.TRANSPARENT)
      setColorFilter(Color.DKGRAY)
      contentDescription = "Close"
      setOnClickListener { finishSignIn() }
    }
    root.addView(
      close,
      FrameLayout.LayoutParams(dp(48), dp(48)).apply {
        gravity = Gravity.END or Gravity.TOP
        topMargin = dp(8)
        marginEnd = dp(8)
      }
    )

    WindowCompat.setDecorFitsSystemWindows(window, false)
    ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.statusBars() or WindowInsetsCompat.Type.displayCutout()
      )
      view.setPadding(bars.left, bars.top, bars.right, view.paddingBottom)
      WindowInsetsCompat.CONSUMED
    }

    setContentView(root)
    WindowInsetsControllerCompat(window, root).isAppearanceLightStatusBars = true
    ViewCompat.requestApplyInsets(root)

    onBackPressedDispatcher.addCallback(
      this,
      object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() {
          finishSignIn()
        }
      }
    )
  }

  override fun onDestroy() {
    if (!finished) {
      finishSignIn(close = false)
    }
    if (::webView.isInitialized) {
      (webView.parent as? ViewGroup)?.removeView(webView)
      webView.destroy()
    }
    super.onDestroy()
  }

  private fun finishSignIn(result: Result<AppleCredentialRecord> = canceledSignIn(), close: Boolean = true) {
    if (finished) {
      return
    }
    finished = true
    AppleSignInCoordinator.finish(intent.getStringExtra(AppleSignInCoordinator.EXTRA_REQUEST_ID), result)
    if (close) {
      finish()
    }
  }

  private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}

internal fun Uri.matchesRedirect(expected: Uri): Boolean =
  scheme == expected.scheme && host == expected.host && port == expected.port &&
    path.orEmpty().trimEnd('/') == expected.path.orEmpty().trimEnd('/')
