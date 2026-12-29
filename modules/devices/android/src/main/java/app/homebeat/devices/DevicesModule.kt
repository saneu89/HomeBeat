package app.homebeat.devices

import android.bluetooth.BluetoothA2dp
import android.bluetooth.BluetoothProfile
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import androidx.core.content.ContextCompat
import androidx.mediarouter.app.SystemOutputSwitcherDialogController
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** BluetoothLeAudio.ACTION_LE_AUDIO_CONNECTION_STATE_CHANGED, gibt es erst ab Android 13. */
private const val LE_AUDIO_CHANGED = "android.bluetooth.action.LE_AUDIO_CONNECTION_STATE_CHANGED"
/** Bis der Ton wirklich auf dem Gerät liegt; vorher spielte kurz der Handy-Lautsprecher. */
private const val BLUETOOTH_SETTLE_MS = 1500L
private const val WORK_TIMEOUT_MS = 120_000L
private const val DLNA_TICK_MS = 3000L

class DevicesModule : Module() {
  private val handler = Handler(Looper.getMainLooper())
  private var cast: CastDevices? = null
  private var dlnaSearch: DlnaSearch? = null
  private var mediaServer: MediaServer? = null
  /** Takt zum Abgleich mit dem DLNA-Gerät; JS-Timer stehen still, sobald die App nicht sichtbar ist. */
  private val dlnaTick = object : Runnable {
    override fun run() {
      sendEvent("onDlnaTick", emptyMap<String, Any?>())
      handler.postDelayed(this, DLNA_TICK_MS)
    }
  }
  private val wakeLock by lazy {
    (requireContext().getSystemService(Context.POWER_SERVICE) as PowerManager)
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "homebeat:work")
      .apply { setReferenceCounted(false) }
  }

  private val bluetooth = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      if (intent.getIntExtra(BluetoothProfile.EXTRA_STATE, -1) != BluetoothProfile.STATE_CONNECTED) return
      handler.removeCallbacks(announceBluetooth)
      handler.postDelayed(announceBluetooth, BLUETOOTH_SETTLE_MS)
    }
  }
  private val announceBluetooth = Runnable { sendEvent("onBluetoothConnected", emptyMap<String, Any?>()) }

  private fun requireContext(): Context = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("Devices")

    Events("onCastChange", "onBluetoothConnected", "onDlnaFound", "onDlnaTick", "onMediaExpired")

    // Ohne sichtbare App hält React Native alle Timer an, außer es läuft ein Headless-Task. `HomeBeatWork` (background.ts)
    // endet, sobald die Arbeit mit dieser Nummer fertig ist.
    AsyncFunction("beginWork") { id: Int ->
      val context = requireContext() as? ReactContext ?: return@AsyncFunction
      wakeLock.acquire(WORK_TIMEOUT_MS)
      val data = Arguments.createMap().apply { putInt("id", id) }
      HeadlessJsTaskContext.getInstance(context).startTask(HeadlessJsTaskConfig("HomeBeatWork", data, WORK_TIMEOUT_MS, true))
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("endAllWork") {
      if (wakeLock.isHeld) wakeLock.release()
    }.runOnQueue(Queues.MAIN)

    // Auswahl der Tonausgabe von Android (Handy, Kopfhörer, Bluetooth); false = gibt es auf diesem Handy nicht.
    AsyncFunction("showOutputSwitcher") {
      SystemOutputSwitcherDialogController.showDialog(appContext.currentActivity ?: requireContext())
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("searchCast") { on: Boolean ->
      cast?.search(on)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("connectCast") { id: String ->
      cast?.connect(id) ?: false
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("disconnectCast") {
      cast?.disconnect()
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("searchDlna") { on: Boolean ->
      dlnaSearch?.stop()
      dlnaSearch = if (on) DlnaSearch(requireContext()) { sendEvent("onDlnaFound", mapOf("location" to it)) }.also { it.start() } else null
    }

    // Webserver für das verbundene DLNA-Gerät; läuft bis stopMediaServer.
    AsyncFunction("startMediaServer") { deviceHost: String ->
      stopServer()
      mediaServer = MediaServer(requireContext().applicationContext, deviceHost) { sendEvent("onMediaExpired", mapOf("path" to it)) }
      handler.postDelayed(dlnaTick, DLNA_TICK_MS)
    }

    AsyncFunction("serveMedia") { uri: String, headers: Map<String, String>, mime: String, extension: String ->
      val server = mediaServer ?: throw IllegalStateException("Nicht verbunden")
      server.add(MediaSource(uri, headers, mime), extension)
    }

    // Antwort auf onMediaExpired: frische Adresse für denselben Song (ab APK 0.7.0).
    AsyncFunction("renewMedia") { path: String, uri: String, headers: Map<String, String> ->
      mediaServer?.renew(path, uri, headers)
    }

    Function("mediaServerLog") {
      mediaServer?.recentLog() ?: emptyList<String>()
    }

    AsyncFunction("stopMediaServer") {
      stopServer()
    }

    OnStartObserving("onCastChange") {
      handler.post {
        if (cast == null) cast = CastDevices(requireContext()) { sendEvent("onCastChange", it) }.also { it.start() }
      }
    }

    OnStopObserving("onCastChange") {
      handler.post(::stopCast)
    }

    OnStartObserving("onBluetoothConnected") {
      val filter = IntentFilter(BluetoothA2dp.ACTION_CONNECTION_STATE_CHANGED).apply { addAction(LE_AUDIO_CHANGED) }
      // Meldungen des Systems; ab Android 12 kommen sie nur mit der Berechtigung „Geräte in der Nähe“ an.
      ContextCompat.registerReceiver(requireContext(), bluetooth, filter, ContextCompat.RECEIVER_EXPORTED)
    }

    OnStopObserving("onBluetoothConnected") {
      stopBluetooth()
    }

    OnDestroy {
      handler.post(::stopCast)
      stopBluetooth()
      dlnaSearch?.stop()
      stopServer()
    }
  }

  private fun stopServer() {
    handler.removeCallbacks(dlnaTick)
    mediaServer?.stop()
    mediaServer = null
  }

  private fun stopCast() {
    cast?.stop()
    cast = null
  }

  private fun stopBluetooth() {
    handler.removeCallbacks(announceBluetooth)
    try {
      appContext.reactContext?.unregisterReceiver(bluetooth)
    } catch (_: IllegalArgumentException) {
      // war nicht angemeldet
    }
  }
}
