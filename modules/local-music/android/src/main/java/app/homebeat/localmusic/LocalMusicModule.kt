package app.homebeat.localmusic

import android.content.Context
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class LocalMusicModule : Module() {
  private val handler = Handler(Looper.getMainLooper())
  private var lastInCall: Boolean? = null

  // shortcut: fragt den Audio-Modus jede Sekunde ab statt OnModeChangedListener (erst ab Android 12); reicht für „bei Anruf pausieren“.
  private val pollCall = object : Runnable {
    override fun run() {
      val am = appContext.reactContext?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
      // Klingeln, Telefonat oder Internet-Anruf (WhatsApp usw.): alles außer MODE_NORMAL.
      val inCall = am != null && am.mode != AudioManager.MODE_NORMAL
      if (inCall != lastInCall) {
        lastInCall = inCall
        sendEvent("onCallChange", mapOf("inCall" to inCall))
      }
      handler.postDelayed(this, 1000)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("LocalMusic")

    Events("onCallChange")

    // Läuft auf einem Hintergrund-Thread; ohne Berechtigung wirft Android eine SecurityException, die in JS ankommt.
    AsyncFunction("getMusic") {
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      return@AsyncFunction queryMusic(context.contentResolver)
    }

    // Nur solange JS zuhört (Einstellung „Weiterspielen, wenn andere Apps Ton abspielen“).
    OnStartObserving("onCallChange") {
      lastInCall = null
      handler.removeCallbacks(pollCall)
      handler.post(pollCall)
    }

    OnStopObserving("onCallChange") {
      handler.removeCallbacks(pollCall)
    }

    OnDestroy {
      handler.removeCallbacks(pollCall)
    }
  }
}
