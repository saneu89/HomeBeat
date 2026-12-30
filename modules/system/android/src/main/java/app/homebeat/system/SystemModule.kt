package app.homebeat.system

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Startsymbole: Namen der Activity-Aliase aus plugins/withAppIcons.js, der erste ist ab Werk aktiv. */
private val ICONS = listOf("Standard", "Dunkel", "Bunt")

class SystemModule : Module() {
  private var equalizer: SoundEqualizer? = null
  private var sound: SoundOutput? = null

  private fun sound(): SoundOutput =
    sound ?: SoundOutput(requireContext().applicationContext) { sendEvent("onSoundChange", it) }.also { sound = it }

  private fun requireContext(): Context = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("HomeBeatSystem")

    Events("onSoundChange")

    // Lautstärke der Musik (0 bis max) und Gerät, über das sie klingt: { volume, max, output: { name, kind } }.
    Function("sound") { sound().state() }

    AsyncFunction("setVolume") { value: Int -> sound().setVolume(value) }

    OnStartObserving("onSoundChange") { sound().start() }

    OnStopObserving("onSoundChange") { sound?.stop() }

    // Fünf Werte in dB (60 Hz bis 14 kHz), leer = aus; false = auf diesem Handy oder gerade nicht möglich.
    AsyncFunction("setEqualizer") { gains: List<Double>, promise: Promise ->
      val eq = equalizer ?: SoundEqualizer(requireContext().applicationContext).also { equalizer = it }
      eq.apply(gains) { promise.resolve(it) }
    }.runOnQueue(Queues.MAIN)

    // Farben vom Handy („Material You“), null vor Android 12.
    Function("systemColors") {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return@Function null
      val context = requireContext()
      fun hex(id: Int) = String.format("#%06x", context.getColor(id) and 0xffffff)
      mapOf(
        "accent" to hex(android.R.color.system_accent1_600),
        "neutral" to hex(android.R.color.system_neutral1_500)
      )
    }

    Function("appIcon") {
      val context = requireContext()
      ICONS.firstOrNull { state(context, it) == PackageManager.COMPONENT_ENABLED_STATE_ENABLED } ?: ICONS.first()
    }

    AsyncFunction("setAppIcon") { name: String ->
      require(name in ICONS) { "Unbekanntes Symbol: $name" }
      val context = requireContext()
      // Erst das neue an, dann die übrigen aus – sonst wäre die App kurz ganz vom Startbildschirm verschwunden.
      enable(context, name, true)
      ICONS.filter { it != name }.forEach { enable(context, it, false) }
    }

    // Eigener Ordner der App auf einer eingelegten SD-Karte (ohne Berechtigung beschreibbar), sonst null.
    Function("sdCard") {
      val folder = requireContext().getExternalFilesDirs(null).firstOrNull {
        it != null && Environment.isExternalStorageRemovable(it) && Environment.getExternalStorageState(it) == Environment.MEDIA_MOUNTED
      } ?: return@Function null
      mapOf("uri" to Uri.fromFile(folder).toString(), "free" to folder.usableSpace.toDouble())
    }

    // Wächter fürs Wegwischen (TileCleanup.kt); starten darf ihn die App nur, solange sie sichtbar ist.
    OnActivityEntersForeground { appContext.reactContext?.let { TaskWatcher.start(it.applicationContext) } }

    OnDestroy {
      sound?.stop()
      sound = null
      equalizer?.release()
      equalizer = null
    }
  }

  private fun alias(context: Context, name: String) = ComponentName(context.packageName, "${context.packageName}.Icon$name")

  private fun state(context: Context, name: String) = context.packageManager.getComponentEnabledSetting(alias(context, name))

  private fun enable(context: Context, name: String, on: Boolean) = context.packageManager.setComponentEnabledSetting(
    alias(context, name),
    if (on) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
    PackageManager.DONT_KILL_APP
  )
}
