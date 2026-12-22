package expo.modules.applesignin

import android.webkit.JavascriptInterface
import org.json.JSONException
import org.json.JSONObject

internal fun canceledSignIn(): Result<AppleCredentialRecord> =
  Result.failure(AppleAuthNativeError("ERR_REQUEST_CANCELED", "The user canceled Apple sign-in."))

internal class FormInterceptor(
  private val expectedState: String,
  private val callback: (Result<AppleCredentialRecord>) -> Unit,
) {
  @JavascriptInterface
  fun processFormData(formData: String) {
    callback(parse(formData))
  }

  private fun parse(formData: String): Result<AppleCredentialRecord> {
    val fields = json(formData)
      ?: return Result.failure(AppleAuthNativeError("ERR_INVALID_RESPONSE", "Apple returned an unreadable form response."))
    val state = fields.text("state") ?: return canceledSignIn()
    val token = fields.text("id_token")
    val code = fields.text("code")
    val rawUser = fields.text("user")
    if (token == null && code == null && rawUser == null) {
      return canceledSignIn()
    }
    if (state != expectedState) {
      return Result.failure(AppleAuthNativeError("ERR_INVALID_RESPONSE", "OAuth state does not match."))
    }

    val user = rawUser?.let(::json)
    val name = user?.optJSONObject("name")
    return Result.success(
      AppleCredentialRecord(
        identityToken = token,
        authorizationCode = code,
        email = user?.text("email"),
        givenName = name?.text("firstName"),
        familyName = name?.text("lastName"),
        state = state,
      )
    )
  }

  private fun JSONObject.text(key: String): String? = (opt(key) as? String)?.takeUnless { it.isBlank() }

  private fun json(raw: String): JSONObject? = try {
    JSONObject(raw)
  } catch (_: JSONException) {
    null
  }

  companion object {
    const val NAME = "FormInterceptorInterface"

    /** Script that collects every named form element on the page into one object and passes it as JSON to [NAME]. */
    val JS_TO_INJECT =
      """
      (function () {
        var data = {};
        for (var i = 0; i < document.forms.length; i++) {
          var elements = document.forms[i].elements;
          for (var j = 0; j < elements.length; j++) {
            if (elements[j].name) {
              data[elements[j].name] = elements[j].value;
            }
          }
        }
        window.$NAME.processFormData(JSON.stringify(data));
      })();
      """.trimIndent()
  }
}
