package app.homebeat.devices

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.SocketTimeoutException
import kotlin.concurrent.thread

private const val SSDP_HOST = "239.255.255.250"
private const val SSDP_PORT = 1900
private const val ASK_EVERY_MS = 3000L
private const val QUESTION = "M-SEARCH * HTTP/1.1\r\nHOST: $SSDP_HOST:$SSDP_PORT\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\n" +
  "ST: urn:schemas-upnp-org:device:MediaRenderer:1\r\n\r\n"

/** WLAN bzw. Kabel – auch dann, wenn ein VPN oder der Mobilfunk gerade Vorrang hat. */
internal fun localNetwork(context: Context): Network? {
  val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
  @Suppress("DEPRECATION")
  return manager.allNetworks.firstOrNull {
    val caps = manager.getNetworkCapabilities(it) ?: return@firstOrNull false
    !caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN) &&
      (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))
  }
}

/** Fragt im WLAN nach DLNA-Wiedergabegeräten (SSDP) und meldet die Adresse ihrer Beschreibung; den Rest macht JS. */
internal class DlnaSearch(private val context: Context, private val onFound: (String) -> Unit) {
  @Volatile private var socket: DatagramSocket? = null

  fun start() {
    if (socket != null) return
    val mine = try {
      DatagramSocket().apply {
        soTimeout = 500
        localNetwork(context)?.bindSocket(this)
      }
    } catch (_: Exception) {
      return // kein WLAN
    }
    socket = mine
    thread(name = "homebeat-ssdp", isDaemon = true) { run(mine) }
  }

  private fun run(mine: DatagramSocket) {
    val question = QUESTION.toByteArray()
    val buffer = ByteArray(4096)
    var asked = 0L
    while (socket === mine) {
      try {
        if (System.currentTimeMillis() - asked > ASK_EVERY_MS) {
          asked = System.currentTimeMillis()
          mine.send(DatagramPacket(question, question.size, InetAddress.getByName(SSDP_HOST), SSDP_PORT))
        }
        val answer = DatagramPacket(buffer, buffer.size)
        mine.receive(answer)
        val text = String(answer.data, 0, answer.length)
        Regex("^location:\\s*(\\S+)", setOf(RegexOption.IGNORE_CASE, RegexOption.MULTILINE)).find(text)?.let { onFound(it.groupValues[1]) }
      } catch (_: SocketTimeoutException) {
        // gleich noch einmal
      } catch (_: Exception) {
        if (socket !== mine) return
        Thread.sleep(1000) // WLAN gerade weg
      }
    }
  }

  fun stop() {
    val old = socket
    socket = null
    old?.close()
  }
}
