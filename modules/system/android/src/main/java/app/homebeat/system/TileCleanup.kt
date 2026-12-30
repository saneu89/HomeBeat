package app.homebeat.system

import android.app.ActivityManager
import android.app.Notification
import android.app.NotificationManager
import android.app.Service
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.IBinder
import android.util.Log

/**
 * Leere Wiedergabe-Kachel nach dem Wegwischen (0.7.2). Media3 sendet in stopForTaskRemoved() die Benachrichtigung
 * noch einmal leer und beendet den Dienst; Android beendet den Prozess („remove task“), bevor sie gelöscht ist.
 * Dieser Prozess kann nicht mehr aufräumen, deshalb plant [TaskWatcher] beim Wegwischen [TileCleanupJob], den
 * Android eine Sekunde später ausführt (meist in einem neuen Prozess). @rntp/player bleibt unverändert.
 */
private const val TAG = "HomeBeatTile"
private const val TILE_ID = 1001 // Media3 DefaultMediaNotificationProvider, ohne Tag
private const val JOB_ID = 0x48420001
private const val PLAYER_SERVICE = "com.doublesymmetry.trackplayer.TrackPlayerPlaybackService"

/**
 * Bekommt onTaskRemoved() nur als gestarteter Dienst. Gestartet, wenn die App sichtbar wird; Android stoppt ihn mit
 * dem Dienst von Media3 zusammen, wenn die App lange im Hintergrund nichts tut – dann ruft Android auch bei Media3
 * kein onTaskRemoved() mehr auf, und es entsteht keine leere Kachel.
 */
class TaskWatcher : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int) = START_NOT_STICKY

  override fun onTaskRemoved(rootIntent: Intent?) {
    TileCleanupJob.schedule(this)
    stopSelf()
  }

  companion object {
    fun start(context: Context) {
      try {
        context.startService(Intent(context, TaskWatcher::class.java))
      } catch (e: IllegalStateException) {
        Log.w(TAG, "Wächter nicht gestartet (App im Hintergrund)", e) // nur im Vordergrund erlaubt
      }
    }
  }
}

class TileCleanupJob : JobService() {
  override fun onStartJob(params: JobParameters?): Boolean {
    try {
      cleanUp(this)
    } catch (e: Exception) {
      Log.w(TAG, "Aufräumen fehlgeschlagen", e)
    }
    return false
  }

  override fun onStopJob(params: JobParameters?) = false

  companion object {
    fun schedule(context: Context) {
      val job = JobInfo.Builder(JOB_ID, ComponentName(context, TileCleanupJob::class.java))
        .setMinimumLatency(1000)
        .setOverrideDeadline(3000) // ohne Frist sammelt Android solche Jobs und startet sie erst viel später
        .build()
      context.getSystemService(JobScheduler::class.java).schedule(job)
    }

    /** Löscht die Kachel nur, wenn kein Player-Dienst läuft, sie nicht zu einem Vordergrunddienst gehört und keinen Titel hat. */
    fun cleanUp(context: Context): Boolean {
      val notifications = context.getSystemService(NotificationManager::class.java)
      val tile = notifications.activeNotifications.firstOrNull { it.id == TILE_ID && it.tag == null } ?: return false
      @Suppress("DEPRECATION") // liefert seit Android 8 weiterhin die eigenen Dienste
      val playerRunning = context.getSystemService(ActivityManager::class.java).getRunningServices(Int.MAX_VALUE)
        .any { it.service.packageName == context.packageName && it.service.className == PLAYER_SERVICE }
      val foreground = tile.notification.flags and Notification.FLAG_FOREGROUND_SERVICE != 0
      val title = tile.notification.extras.getCharSequence(Notification.EXTRA_TITLE)
      if (playerRunning || foreground || !title.isNullOrEmpty()) return false
      notifications.cancel(TILE_ID)
      Log.i(TAG, "Leere Wiedergabe-Kachel entfernt")
      return true
    }
  }
}
