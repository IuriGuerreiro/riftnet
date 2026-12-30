package app.riftnet.googlelogin

import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class GoogleLoginModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("GoogleLogin")

    AsyncFunction("getIdToken") Coroutine { clientId: String, nonce: String ->
      val activity = appContext.throwingActivity
      val option = GetSignInWithGoogleOption.Builder(clientId).setNonce(nonce).build()
      val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
      try {
        val result = CredentialManager.create(activity).getCredential(activity, request)
        GoogleIdTokenCredential.createFrom(result.credential.data).idToken
      } catch (e: GetCredentialCancellationException) {
        // WARN: a package or SHA-1 missing in Google Cloud also arrives as a cancel, "Account reauth failed".
        if (e.message.orEmpty().contains("reauth")) throw e
        null
      }
    }
  }
}
