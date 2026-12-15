package app.homebeat.devices

import android.content.Context
import androidx.core.content.ContextCompat
import androidx.mediarouter.media.MediaRouteSelector
import androidx.mediarouter.media.MediaRouter
import com.google.android.gms.cast.CastMediaControlIntent
import com.google.android.gms.cast.framework.CastContext
import com.google.android.gms.cast.framework.CastSession
import com.google.android.gms.cast.framework.SessionManagerListener

/**
 * Cast-Geräte im WLAN: suchen, verbinden, trennen. Den Ton gibt @rntp/player selbst an das verbundene Gerät weiter
 * (CastPlayer), hier geht es nur um die Geräteliste und den Zustand. Alle Funktionen gehören auf den Haupt-Thread.
 */
internal class CastDevices(private val context: Context, private val onChange: (Map<String, Any?>) -> Unit) {
  private val selector = MediaRouteSelector.Builder()
    .addControlCategory(CastMediaControlIntent.categoryForCast(CastMediaControlIntent.DEFAULT_MEDIA_RECEIVER_APPLICATION_ID))
    .build()
  private val router = MediaRouter.getInstance(context)
  private var cast: CastContext? = null
  private var available = true
  private var connecting: String? = null
  private var searching = false

  private val routes = object : MediaRouter.Callback() {
    override fun onRouteAdded(router: MediaRouter, route: MediaRouter.RouteInfo) = report()
    override fun onRouteRemoved(router: MediaRouter, route: MediaRouter.RouteInfo) = report()
    override fun onRouteChanged(router: MediaRouter, route: MediaRouter.RouteInfo) = report()
  }

  private val sessions = object : SessionManagerListener<CastSession> {
    override fun onSessionStarting(session: CastSession) = connectingTo(session)
    override fun onSessionResuming(session: CastSession, sessionId: String) = connectingTo(session)
    override fun onSessionStarted(session: CastSession, sessionId: String) = settled()
    override fun onSessionResumed(session: CastSession, wasSuspended: Boolean) = settled()
    override fun onSessionStartFailed(session: CastSession, error: Int) = settled()
    override fun onSessionResumeFailed(session: CastSession, error: Int) = settled()
    override fun onSessionEnded(session: CastSession, error: Int) = settled()
    override fun onSessionEnding(session: CastSession) = Unit
    override fun onSessionSuspended(session: CastSession, reason: Int) = Unit
  }

  private fun connectingTo(session: CastSession) {
    connecting = session.castDevice?.friendlyName ?: connecting ?: ""
    report()
  }

  private fun settled() {
    connecting = null
    report()
  }

  fun start() {
    try {
      CastContext.getSharedInstance(context, ContextCompat.getMainExecutor(context))
        .addOnSuccessListener {
          cast = it
          it.sessionManager.addSessionManagerListener(sessions, CastSession::class.java)
          report()
        }
        .addOnFailureListener { unavailable() }
    } catch (_: Exception) {
      // Handy ohne Google-Dienste
      unavailable()
    }
  }

  private fun unavailable() {
    available = false
    report()
  }

  fun stop() {
    search(false)
    cast?.sessionManager?.removeSessionManagerListener(sessions, CastSession::class.java)
    cast = null
  }

  /** Aktive Suche kostet Akku, deshalb nur, solange das Auswahlfenster offen ist. */
  fun search(on: Boolean) {
    if (on == searching) return
    searching = on
    if (on) {
      router.addCallback(selector, routes, MediaRouter.CALLBACK_FLAG_REQUEST_DISCOVERY or MediaRouter.CALLBACK_FLAG_PERFORM_ACTIVE_SCAN)
    } else {
      router.removeCallback(routes)
    }
    report()
  }

  fun connect(id: String): Boolean {
    val route = devices().firstOrNull { it.id == id } ?: return false
    connecting = route.name
    report()
    router.selectRoute(route)
    return true
  }

  fun disconnect() {
    connecting = null
    cast?.sessionManager?.endCurrentSession(true)
    report()
  }

  private fun devices() = router.routes.filter { !it.isDefault && it.isEnabled && it.matchesSelector(selector) }

  private fun report() {
    val session = cast?.sessionManager?.currentCastSession?.takeIf { it.isConnected }
    onChange(
      mapOf(
        "available" to available,
        "state" to if (session != null) "connected" else if (connecting != null) "connecting" else "none",
        "device" to (session?.castDevice?.friendlyName ?: connecting),
        "devices" to devices().map { mapOf("id" to it.id, "name" to it.name, "description" to it.description) }
      )
    )
  }
}

