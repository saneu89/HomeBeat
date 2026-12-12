package app.homebeat.localmusic

import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class LocalMusicModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("LocalMusic")

    // Läuft auf einem Hintergrund-Thread; ohne Berechtigung wirft Android eine SecurityException, die in JS ankommt.
    AsyncFunction("getMusic") {
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      return@AsyncFunction queryMusic(context.contentResolver)
    }
  }
}
