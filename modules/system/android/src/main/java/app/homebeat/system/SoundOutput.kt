package app.homebeat.system

import android.content.Context
import android.database.ContentObserver
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings

/**
 * Lautstärke der Musik (STREAM_MUSIC) und das Gerät, über das sie gerade klingt (v9.3, Block 6).
 * `onChange` meldet jede Änderung, auch über die Lautstärketasten und beim Verbinden eines Bluetooth-Geräts.
 */
class SoundOutput(private val context: Context, private val onChange: (Map<String, Any?>) -> Unit) {
  private val audio: AudioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private val handler = Handler(Looper.getMainLooper())
  private var last: Map<String, Any?>? = null

  // Die Lautstärke steht in den Systemeinstellungen; ihre Änderung meldet Android dort.
  private val volumeObserver = object : ContentObserver(handler) {
    override fun onChange(selfChange: Boolean) = report()
  }
  private val deviceCallback = object : AudioDeviceCallback() {
    override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>?) = report()
    override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>?) = report()
  }

  fun state(): Map<String, Any?> = mapOf(
    "volume" to audio.getStreamVolume(AudioManager.STREAM_MUSIC),
    "max" to audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC),
    "output" to output()
  )

  fun setVolume(value: Int) {
    val max: Int = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
    audio.setStreamVolume(AudioManager.STREAM_MUSIC, value.coerceIn(0, max), 0)
  }

  fun start() {
    last = null
    context.contentResolver.registerContentObserver(Settings.System.CONTENT_URI, true, volumeObserver)
    audio.registerAudioDeviceCallback(deviceCallback, handler)
  }

  fun stop() {
    context.contentResolver.unregisterContentObserver(volumeObserver)
    audio.unregisterAudioDeviceCallback(deviceCallback)
  }

  private fun report() {
    val now: Map<String, Any?> = state()
    if (now == last) return
    last = now
    onChange(now)
  }

  /** Name und Art des Ausgabegeräts der Musik. */
  private fun output(): Map<String, Any?> {
    val outputs: List<AudioDeviceInfo> = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).toList()
    val device: AudioDeviceInfo? = mediaRoute(outputs) ?: outputs.minByOrNull { rank(it.type) }?.takeIf { rank(it.type) < UNKNOWN_RANK }
    val kind: String = device?.let { kind(it.type) } ?: "phone"
    val name: String = if (kind == "phone") "" else device?.productName?.toString().orEmpty()
    return mapOf("name" to name, "kind" to kind)
  }

  // Ab Android 13 sagt Android selbst, wohin Musik gerade geht.
  private fun mediaRoute(outputs: List<AudioDeviceInfo>): AudioDeviceInfo? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return null
    val media: AudioAttributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).build()
    val route = audio.getAudioDevicesForAttributes(media).firstOrNull() ?: return null
    return outputs.firstOrNull { it.type == route.type && (route.address.isEmpty() || it.address == route.address) }
      ?: outputs.firstOrNull { it.type == route.type }
  }

  // Ältere Android-Fassungen: Android spielt Musik über das zuletzt verbundene Gerät in dieser Reihenfolge.
  private fun rank(type: Int): Int = when (kind(type)) {
    "bluetooth" -> 0
    "usb", "wired" -> 1
    "hdmi" -> 2
    "phone" -> if (type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) 3 else UNKNOWN_RANK
    else -> UNKNOWN_RANK
  }

  private fun kind(type: Int): String = when (type) {
    AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
    AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_BLE_SPEAKER, AudioDeviceInfo.TYPE_BLE_BROADCAST -> "bluetooth"
    AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
    AudioDeviceInfo.TYPE_LINE_ANALOG, AudioDeviceInfo.TYPE_AUX_LINE -> "wired"
    AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_USB_ACCESSORY -> "usb"
    AudioDeviceInfo.TYPE_HDMI, AudioDeviceInfo.TYPE_HDMI_ARC, AudioDeviceInfo.TYPE_HDMI_EARC -> "hdmi"
    AudioDeviceInfo.TYPE_BUILTIN_SPEAKER, AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> "phone"
    else -> "other"
  }

  private companion object {
    const val UNKNOWN_RANK: Int = 9
  }
}
