package expo.modules.applesignin

import expo.modules.applesignin.AppleSignInCoordinator as Coordinator
import io.github.expo.modules.v2.JavaScriptThrowable
import java.util.concurrent.atomic.AtomicReference
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.yield
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class AppleSignInTest {
  @Test fun formFields() {
    val values = listOf(null, " ", "🍎", false, JSONObject.NULL)
    val profile = """{"email":"a@example.com","name":{"firstName":"Renée","lastName":"李"}}"""
    for (state in values + "ok") for (token in values) for (code in values) for (user in values + profile) {
      val body = JSONObject().put("state", state).put("id_token", token).put("code", code).put("user", user)
      val result = parse(body.toString())
      when {
        state != "ok" && state != "🍎" -> assertError("ERR_REQUEST_CANCELED", result)
        token != "🍎" && code != "🍎" && user != "🍎" && user != profile -> assertError("ERR_REQUEST_CANCELED", result)
        state != "ok" -> assertError("ERR_INVALID_RESPONSE", result)
        else -> assertEquals(
          AppleCredentialRecord(
            identityToken = "🍎".takeIf { token == it },
            authorizationCode = "🍎".takeIf { code == it },
            email = "a@example.com".takeIf { user == profile },
            givenName = "Renée".takeIf { user == profile },
            familyName = "李".takeIf { user == profile },
            state = "ok",
          ), result.getOrThrow()
        )
      }
    }
    for (malformed in listOf("", "{", "null", "[]")) {
      assertError("ERR_INVALID_RESPONSE", parse(malformed))
    }
  }

  @Test fun optionalProfileFieldsAreIndependent() {
    val values = listOf(null, "Ada", "", "  ", 42, JSONObject.NULL, false)
    for (first in values) for (last in values) for (email in values) {
      val name = JSONObject().put("firstName", first).put("lastName", last)
      val user = JSONObject().put("name", name).put("email", email)
      val form = JSONObject().put("state", "ok").put("id_token", "id").put("user", user.toString())
      val expected = AppleCredentialRecord(
        identityToken = "id",
        state = "ok",
        givenName = "Ada".takeIf { first == it },
        familyName = "Ada".takeIf { last == it },
        email = "Ada".takeIf { email == it },
      )
      assertEquals(expected, parse(form.toString()).getOrThrow())
    }
    for (user in listOf("{", "null", """{"name":"Ada"}""", """{"name":[1,2]}""")) {
      val form = JSONObject().put("state", "ok").put("id_token", "id").put("user", user)
      assertEquals(AppleCredentialRecord(identityToken = "id", state = "ok"), parse(form.toString()).getOrThrow())
    }
  }

  @Test fun missingConfigurationFailsBeforeOpeningAnActivity() = runBlocking {
    for (options in listOf(SignInOptions(), SignInOptions(clientId = "test"), SignInOptions(redirectUri = "https://app.example.com"))) {
      assertError("ERR_NOT_CONFIGURED", runCatching { Coordinator.signIn(options) })
    }
  }

  @Test fun scopeOrder() {
    fun check(input: List<String>) {
      val expected = input.map { if (it == "email") it else "name" }.toSet()
      assertEquals(expected.joinToString(" "), Coordinator.appleScopes(input))
      if (input.size < 4) {
        for (next in listOf("name", "fullName", "email")) {
          check(input + next)
        }
      }
    }
    check(emptyList())
  }

  @Test fun concurrentStartsAndLateCompletions() = runBlocking {
    withTimeout(10000) {
      var previous: String? = null
      for (size in 2..32) {
        val owner = AtomicReference<String>()
        val attempts = List(size) {
          async(Dispatchers.Default) {
            runCatching { Coordinator.awaitResult { id -> check(owner.compareAndSet(null, id)) } }
          }
        }
        while (owner.get() == null || attempts.count { it.isCompleted } < size - 1) {
          yield()
        }
        val winner = AppleCredentialRecord(state = size.toString())
        Coordinator.finish(previous, canceledSignIn())
        Coordinator.finish(owner.get(), Result.success(winner))
        Coordinator.finish(owner.get(), canceledSignIn())
        previous = owner.get()
        val results = attempts.map { it.await() }
        assertEquals(listOf(winner), results.mapNotNull { it.getOrNull() })
        results.filter { it.isFailure }.forEach { assertError("ERR_REQUEST_FAILED", it) }
      }
    }
  }

  @Test fun cancelingTheWaitingCoroutineAllowsAnotherRequest() = runBlocking {
    var previous: String? = null
    val canceled = async(start = CoroutineStart.UNDISPATCHED) {
      Coordinator.awaitResult { previous = it }
    }
    canceled.cancelAndJoin()
    val winner = AppleCredentialRecord(state = "next")
    val actual = withTimeout(2000) {
      Coordinator.awaitResult { id ->
        Coordinator.finish(previous, canceledSignIn())
        Coordinator.finish(id, Result.success(winner))
      }
    }
    assertEquals(winner, actual)
  }

  @Test fun launchAndActivityFailuresReleaseTheSlot() = runBlocking {
    repeat(8) {
      val cause = IllegalStateException()
      val failed = runCatching { Coordinator.awaitResult { throw cause } }
      assertError("ERR_REQUEST_FAILED", failed)
      assertSame(cause, failed.exceptionOrNull()?.cause)
      assertError("ERR_REQUEST_CANCELED", runCatching {
        Coordinator.awaitResult { id -> Coordinator.finish(id, canceledSignIn()) }
      })
    }
  }

  private fun parse(body: String): Result<AppleCredentialRecord> {
    val replies = mutableListOf<Result<AppleCredentialRecord>>()
    FormInterceptor("ok") { replies.add(it) }.processFormData(body)
    return replies.single()
  }

  private fun assertError(code: String, result: Result<AppleCredentialRecord>) {
    val error = result.exceptionOrNull() as JavaScriptThrowable
    assertEquals(code, error.code)
    assertFalse(error.message.isNullOrBlank())
    assertFalse(error.message!!.contains(code))
  }
}
