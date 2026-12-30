package expo.modules.applesignin

import android.content.Intent
import android.content.pm.ActivityInfo
import android.net.Uri
import android.os.Build
import android.os.Looper
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import expo.modules.applesignin.AppleSignInCoordinator as Coordinator
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [26, 35, 37])
class AppleActivityTest {
  private val callback = "https://app.example.com:8443/auth/return/"

  @Test fun redirectComponents() {
    for (scheme in listOf("http", "https")) for (host in listOf("app.example.com", "example.com")) {
      for (port in listOf("", ":8443")) for (path in listOf("/auth/return", "/auth/other")) {
        for (suffix in listOf("", "/", "///", "?a=b", "/#x")) {
          val url = Uri.parse("$scheme://$host$port$path$suffix")
          assertEquals("$scheme://$host$port$path/" == callback, url.matchesRedirect(Uri.parse(callback)))
        }
      }
    }
  }

  @Test fun missingOrBlankExtrasFinishWithoutCreatingAWebView() = runBlocking {
    for (key in listOf(Coordinator.EXTRA_CLIENT_ID, Coordinator.EXTRA_REDIRECT_URI)) {
      for (value in listOf(null, "", "  ")) {
        val options = SignInOptions(clientId = "test", redirectUri = callback)
        val result = async(start = CoroutineStart.UNDISPATCHED) {
          runCatching { Coordinator.signIn(options) }
        }
        val intent = shadowOf(RuntimeEnvironment.getApplication()).nextStartedActivity
        val id = intent.getStringExtra(Coordinator.EXTRA_REQUEST_ID)
        assertFalse(id.isNullOrBlank())
        assertEquals(id, intent.getStringExtra(Coordinator.EXTRA_STATE))
        assertTrue(intent.flags and Intent.FLAG_ACTIVITY_NEW_TASK != 0)
        if (value == null) intent.removeExtra(key) else intent.putExtra(key, value)
        val controller = Robolectric.buildActivity(AppleSignInActivity::class.java, intent).create()
        assertTrue(controller.get().isFinishing)
        controller.destroy()
        val failure = withTimeout(2000) { result.await() }.exceptionOrNull() as AppleAuthNativeError
        assertEquals("ERR_NOT_CONFIGURED", failure.code)
      }
    }
  }

  private fun request(url: String, method: String) = object : WebResourceRequest {
    override fun getUrl(): Uri = Uri.parse(url)
    override fun getMethod() = method
    override fun getRequestHeaders() = emptyMap<String, String>()
    override fun isForMainFrame() = true
    override fun isRedirect() = false
    override fun hasGesture() = false
  }

  @Test fun canceledRequestsDismissOnlyTheirOwnActivity() = runBlocking {
    val options = SignInOptions(clientId = "test", redirectUri = callback)
    for (started in listOf(true, false)) {
      val first = async(start = CoroutineStart.UNDISPATCHED) { Coordinator.signIn(options) }
      val application = shadowOf(RuntimeEnvironment.getApplication())
      val stale = Robolectric.buildActivity(AppleSignInActivity::class.java, application.nextStartedActivity)
      if (started) stale.setup()
      first.cancelAndJoin()

      val next = async(start = CoroutineStart.UNDISPATCHED) { runCatching { Coordinator.signIn(options) } }
      val active = Robolectric.buildActivity(AppleSignInActivity::class.java, application.nextStartedActivity).setup()
      if (!started) stale.create()
      shadowOf(Looper.getMainLooper()).idle()
      assertTrue(stale.get().isFinishing)
      if (started) stale.pause().stop()
      stale.destroy()
      assertFalse(active.get().isFinishing)
      assertFalse(next.isCompleted)
      active.get().onBackPressedDispatcher.onBackPressed()
      active.pause().stop().destroy()
      val failure = withTimeout(2000) { next.await() }.exceptionOrNull() as AppleAuthNativeError
      assertEquals("ERR_REQUEST_CANCELED", failure.code)
    }
  }

  @Test fun interceptsOnlyMatchingPostsWhileTheActivityIsOpen() = runBlocking {
    for (close in listOf(false, true)) {
      val options = SignInOptions(clientId = "example", redirectUri = callback, scopes = listOf("email", "fullName"))
      val result = async(start = CoroutineStart.UNDISPATCHED) { runCatching { Coordinator.signIn(options) } }
      val intent = shadowOf(RuntimeEnvironment.getApplication()).nextStartedActivity
      val controller = Robolectric.buildActivity(AppleSignInActivity::class.java, intent).setup()
      val activity = controller.get()
      val root = activity.findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
      val view = root.getChildAt(0) as WebView
      val authorize = Uri.parse(view.url)
      assertEquals("email name", authorize.getQueryParameter("scope"))
      assertNull(authorize.getQueryParameter("nonce"))
      val client = view.webViewClient
      client.shouldInterceptRequest(view, request(callback, "GET"))
      client.shouldInterceptRequest(view, request(callback + "other", "POST"))
      shadowOf(Looper.getMainLooper()).idle()
      assertNull(shadowOf(view).lastEvaluatedJavascript)
      client.shouldInterceptRequest(view, request(callback + "?from=apple", "POST"))
      if (close) activity.onBackPressedDispatcher.onBackPressed()
      shadowOf(Looper.getMainLooper()).idle()
      assertEquals(if (close) null else FormInterceptor.JS_TO_INJECT, shadowOf(view).lastEvaluatedJavascript)
      controller.pause().stop().destroy()
      val failure = withTimeout(2000) { result.await() }.exceptionOrNull() as AppleAuthNativeError
      assertEquals("ERR_REQUEST_CANCELED", failure.code)
    }
  }

  @Test fun activityLayoutAndFirstResult() = runBlocking {
    for (exit in listOf("close", "back", "destroy", "success", "wrong state")) {
      val options = SignInOptions(clientId = "test", redirectUri = callback, scopes = emptyList(), state = "ok", nonce = "digest")
      val result = async(start = CoroutineStart.UNDISPATCHED) {
        runCatching { Coordinator.signIn(options) }
      }
      val intent = shadowOf(RuntimeEnvironment.getApplication()).nextStartedActivity
      val controller = Robolectric.buildActivity(AppleSignInActivity::class.java, intent).setup()
      val activity = controller.get()
      val root = activity.findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
      val webView = root.getChildAt(0) as WebView
      val authorize = Uri.parse(webView.url)
      assertEquals("https://appleid.apple.com/auth/authorize", authorize.buildUpon().clearQuery().build().toString())
      assertEquals("test", authorize.getQueryParameter("client_id"))
      assertEquals("code id_token", authorize.getQueryParameter("response_type"))
      assertEquals(callback, authorize.getQueryParameter("redirect_uri"))
      assertEquals("form_post", authorize.getQueryParameter("response_mode"))
      assertEquals("ok", authorize.getQueryParameter("state"))
      assertEquals("digest", authorize.getQueryParameter("nonce"))
      assertEquals("name email", authorize.getQueryParameter("scope"))
      val info = activity.packageManager.getActivityInfo(activity.componentName, 0)
      assertFalse(info.exported)
      assertEquals(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE,
        info.softInputMode and WindowManager.LayoutParams.SOFT_INPUT_MASK_ADJUST)
      val handled = ActivityInfo.CONFIG_ORIENTATION or ActivityInfo.CONFIG_SCREEN_SIZE or
        ActivityInfo.CONFIG_KEYBOARD_HIDDEN or ActivityInfo.CONFIG_SCREEN_LAYOUT or ActivityInfo.CONFIG_UI_MODE
      assertEquals(handled, info.configChanges and handled)

      val cutouts = if (Build.VERSION.SDK_INT >= 28) listOf(0, 48) else listOf(0)
      for (top in listOf(0, 24, 62)) for (cutout in cutouts) {
        val insets = WindowInsetsCompat.Builder()
          .setInsets(WindowInsetsCompat.Type.statusBars(), Insets.of(0, top, 0, 0))
          .setInsets(WindowInsetsCompat.Type.displayCutout(), Insets.of(cutout, cutout, 0, 0))
          .build()
        ViewCompat.dispatchApplyWindowInsets(root, insets)
        assertEquals(maxOf(top, cutout), root.paddingTop)
        assertEquals(cutout, root.paddingLeft)
      }

      when (exit) {
        "back" -> activity.onBackPressedDispatcher.onBackPressed()
        "close" -> root.getChildAt(1).performClick()
        "success", "wrong state" -> {
          val bridge = shadowOf(webView).getJavascriptInterface(FormInterceptor.NAME) as FormInterceptor
          val state = if (exit == "success") "ok" else "other"
          bridge.processFormData("""{"state":"$state","id_token":"sample"}""")
          bridge.processFormData("{}")
          shadowOf(Looper.getMainLooper()).idle()
        }
      }
      if (exit != "destroy") {
        assertTrue(activity.isFinishing)
      }
      controller.pause().stop().destroy()
      assertTrue(shadowOf(webView).wasDestroyCalled())
      val reply = withTimeout(2000) { result.await() }
      if (exit == "success") {
        assertEquals(AppleCredentialRecord(identityToken = "sample", state = "ok"), reply.getOrThrow())
      } else {
        val expected = if (exit == "wrong state") "ERR_INVALID_RESPONSE" else "ERR_REQUEST_CANCELED"
        assertEquals(expected, (reply.exceptionOrNull() as AppleAuthNativeError).code)
      }
    }
  }
}
