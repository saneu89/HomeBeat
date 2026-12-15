package app.homebeat.system

import android.content.ComponentName
import android.content.Context
import android.media.audiofx.Equalizer
import androidx.core.content.ContextCompat
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import kotlin.math.ln
import kotlin.math.roundToInt

private const val PLAYER_SERVICE = "com.doublesymmetry.trackplayer.TrackPlayerPlaybackService"
/** Mitten der fünf Regler in der App (Hz); dazwischen wird gerechnet, weil jedes Handy andere Bänder hat. */
private val POINTS_HZ = doubleArrayOf(60.0, 230.0, 910.0, 3600.0, 14000.0)

/**
 * Equalizer von Android auf dem Ton des Players. Die nötige Nummer der Audio-Sitzung nennt der Mediendienst von
 * @rntp/player jedem verbundenen MediaController. Alles auf dem Haupt-Thread.
 */
internal class SoundEqualizer(private val context: Context) {
  private var equalizer: Equalizer? = null
  private var session = 0

  /** Fünf Werte in dB; leer = aus. `done(false)`: Das Handy bietet keinen Equalizer. */
  fun apply(gains: List<Double>, done: (Boolean) -> Unit) {
    if (gains.size != POINTS_HZ.size) {
      release()
      return done(true)
    }
    val token = SessionToken(context, ComponentName(context.packageName, PLAYER_SERVICE))
    val future = MediaController.Builder(context, token).buildAsync()
    future.addListener({
      val ok = try {
        set(future.get().audioSessionId, gains)
      } catch (_: Exception) {
        release()
        false
      }
      MediaController.releaseFuture(future)
      done(ok)
    }, ContextCompat.getMainExecutor(context))
  }

  private fun set(id: Int, gains: List<Double>): Boolean {
    if (id <= 0) return false // spielt gerade auf einem anderen Gerät
    if (id != session) release()
    val eq = equalizer ?: Equalizer(0, id).also {
      equalizer = it
      session = id
    }
    val (min, max) = eq.bandLevelRange
    for (band in 0 until eq.numberOfBands) {
      val hz = eq.getCenterFreq(band.toShort()) / 1000.0
      eq.setBandLevel(band.toShort(), (gainAt(hz, gains) * 100).roundToInt().coerceIn(min.toInt(), max.toInt()).toShort())
    }
    eq.enabled = true
    return true
  }

  fun release() {
    equalizer?.release()
    equalizer = null
    session = 0
  }
}

/** Wert zwischen zwei Reglern, gleichmäßig nach Tonhöhe (logarithmisch). */
internal fun gainAt(hz: Double, gains: List<Double>): Double {
  if (hz <= POINTS_HZ.first()) return gains.first()
  if (hz >= POINTS_HZ.last()) return gains.last()
  val i = POINTS_HZ.indexOfLast { it <= hz }
  val part = ln(hz / POINTS_HZ[i]) / ln(POINTS_HZ[i + 1] / POINTS_HZ[i])
  return gains[i] + (gains[i + 1] - gains[i]) * part
}
