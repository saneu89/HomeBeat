package app.homebeat.devices

import android.content.Context
import android.net.Uri
import java.io.BufferedReader
import java.io.InputStream
import java.io.InputStreamReader
import java.io.OutputStream
import java.net.DatagramSocket
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlin.concurrent.thread

private const val CONNECT_MS = 10_000
private const val READ_MS = 30_000
/** Aktueller und nächster Song, dazu etwas Reserve für Geräte, die noch am vorigen lesen. */
private const val KEEP = 4
private const val DLNA = "DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000"

internal class MediaSource(val uri: String, val headers: Map<String, String>, val mime: String)

/**
 * Kleiner Webserver im WLAN für DLNA-Geräte: reicht den Song durch – aus dem Internet oder als Datei vom Handy. Nötig,
 * weil viele Geräte weder https noch fremde Kopfzeilen können. Läuft nur, solange ein Gerät verbunden ist, und gibt
 * nur her, was gerade unter einer zufälligen Adresse angemeldet ist.
 */
internal class MediaServer(private val context: Context, deviceHost: String) {
  private val sources = ConcurrentHashMap<String, MediaSource>()
  private val order = ArrayDeque<String>()
  private val address = localAddress(deviceHost)
  private val server = ServerSocket(0, 16, address)

  init {
    thread(name = "homebeat-dlna", isDaemon = true) {
      while (!server.isClosed) {
        val client = try {
          server.accept()
        } catch (_: Exception) {
          break
        }
        thread(name = "homebeat-dlna-client", isDaemon = true) {
          try {
            client.use(::answer)
          } catch (_: Exception) {
            // Gerät hat abgebrochen, zum Beispiel beim Springen
          }
        }
      }
    }
  }

  /** Eigene Adresse in dem Netz, in dem das Gerät steht. */
  private fun localAddress(host: String) = DatagramSocket().use {
    localNetwork(context)?.bindSocket(it)
    it.connect(InetSocketAddress(host, 9))
    it.localAddress
  }

  @Synchronized
  fun add(source: MediaSource, extension: String): String {
    val path = "/${UUID.randomUUID()}.$extension"
    sources[path] = source
    order.addLast(path)
    if (order.size > KEEP) sources.remove(order.removeFirst())
    return "http://${address.hostAddress}:${server.localPort}$path"
  }

  fun stop() {
    server.close()
    sources.clear()
  }

  private fun answer(client: Socket) {
    client.soTimeout = READ_MS
    val reader = BufferedReader(InputStreamReader(client.getInputStream(), Charsets.ISO_8859_1))
    val (method, path) = (reader.readLine() ?: return).split(" ").let { (it.getOrNull(0) ?: "") to (it.getOrNull(1) ?: "") }
    var range: String? = null
    while (true) {
      val line = reader.readLine() ?: return
      if (line.isEmpty()) break
      if (line.startsWith("range:", ignoreCase = true)) range = line.substringAfter(':').trim()
    }
    val out = client.getOutputStream()
    val source = sources[path]
    if (source == null) return head(out, 404, "Not Found", emptyMap())
    if (method != "GET" && method != "HEAD") return head(out, 405, "Method Not Allowed", emptyMap())
    if (source.uri.startsWith("http")) remote(source, range, method == "HEAD", out) else local(source, range, method == "HEAD", out)
  }

  private fun remote(source: MediaSource, range: String?, headOnly: Boolean, out: OutputStream) {
    val connection = URL(source.uri).openConnection() as HttpURLConnection
    try {
      connection.connectTimeout = CONNECT_MS
      connection.readTimeout = READ_MS
      source.headers.forEach { (name, value) -> connection.setRequestProperty(name, value) }
      connection.setRequestProperty("Accept-Encoding", "identity")
      if (range != null) connection.setRequestProperty("Range", range)
      val status = connection.responseCode
      if (status >= 400) return head(out, if (status == 416) 416 else 502, "Error", emptyMap())
      val headers = media(source)
      connection.getHeaderField("Content-Length")?.let { headers["Content-Length"] = it }
      connection.getHeaderField("Content-Range")?.let { headers["Content-Range"] = it }
      head(out, if (status == 206) 206 else 200, "OK", headers)
      if (!headOnly) connection.inputStream.use { it.copyTo(out, 64 * 1024) }
    } finally {
      connection.disconnect()
    }
  }

  private fun local(source: MediaSource, range: String?, headOnly: Boolean, out: OutputStream) {
    context.contentResolver.openAssetFileDescriptor(Uri.parse(source.uri), "r").use { file ->
      val size = file?.length ?: -1
      if (file == null || size <= 0) return head(out, 404, "Not Found", emptyMap())
      val part = byteRange(range, size) ?: return head(out, 416, "Range Not Satisfiable", mapOf("Content-Range" to "bytes */$size"))
      val length = part.last - part.first + 1
      val headers = media(source)
      headers["Content-Length"] = "$length"
      if (range != null) headers["Content-Range"] = "bytes ${part.first}-${part.last}/$size"
      head(out, if (range != null) 206 else 200, "OK", headers)
      if (headOnly) return
      file.createInputStream().use { input ->
        skip(input, part.first)
        copy(input, out, length)
      }
    }
  }

  private fun media(source: MediaSource) = linkedMapOf(
    "Content-Type" to source.mime,
    "Accept-Ranges" to "bytes",
    "transferMode.dlna.org" to "Streaming",
    "contentFeatures.dlna.org" to DLNA
  )

  private fun head(out: OutputStream, status: Int, text: String, headers: Map<String, String>) {
    val lines = headers.entries.joinToString("") { (name, value) -> "$name: $value\r\n" }
    out.write("HTTP/1.1 $status $text\r\n${lines}Connection: close\r\n\r\n".toByteArray(Charsets.ISO_8859_1))
    out.flush()
  }
}

/** „bytes=5-9“, „bytes=5-“, „bytes=-5“; ohne Angabe die ganze Datei, null = ungültig. */
internal fun byteRange(range: String?, size: Long): LongRange? {
  if (range == null) return 0 until size
  val (from, to) = Regex("^bytes=(\\d*)-(\\d*)$").find(range)?.destructured ?: return null
  val start = if (from.isEmpty()) maxOf(0, size - (to.toLongOrNull() ?: return null)) else from.toLongOrNull() ?: return null
  val end = if (from.isEmpty() || to.isEmpty()) size - 1 else minOf(size - 1, to.toLongOrNull() ?: return null)
  return if (start in 0..end) start..end else null
}

private fun skip(input: InputStream, count: Long) {
  var left = count
  while (left > 0) {
    val done = input.skip(left)
    if (done <= 0) {
      if (input.read() < 0) return
      left--
    } else left -= done
  }
}

private fun copy(input: InputStream, out: OutputStream, count: Long) {
  val buffer = ByteArray(64 * 1024)
  var left = count
  while (left > 0) {
    val read = input.read(buffer, 0, minOf(left, buffer.size.toLong()).toInt())
    if (read < 0) return
    out.write(buffer, 0, read)
    left -= read
  }
}
