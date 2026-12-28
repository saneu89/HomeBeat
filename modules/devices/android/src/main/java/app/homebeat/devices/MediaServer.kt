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
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

private const val CONNECT_MS = 10_000
private const val READ_MS = 30_000
/** Aktueller und nächster Song, dazu etwas Reserve für Geräte, die noch am vorigen lesen. */
private const val KEEP = 4
private const val DLNA = "DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000"
/** So lange wartet eine Anfrage des Geräts auf eine erneuerte Adresse aus der App. */
private const val RENEW_WAIT_S = 10L
private const val LOG_SIZE = 40

/** Adresse und Kopfzeilen kann die App ersetzen, wenn die alte abläuft; `total` = Dateigröße laut Quelle. */
internal class MediaSource(@Volatile var uri: String, @Volatile var headers: Map<String, String>, val mime: String) {
  @Volatile var total: String? = null
}

/**
 * Kleiner Webserver im WLAN für DLNA-Geräte: reicht den Song durch – aus dem Internet oder als Datei vom Handy. Nötig,
 * weil viele Geräte weder https noch fremde Kopfzeilen können. Läuft nur, solange ein Gerät verbunden ist, und gibt
 * nur her, was gerade unter einer zufälligen Adresse angemeldet ist.
 */
internal class MediaServer(private val context: Context, deviceHost: String, private val onExpired: (String) -> Unit) {
  private val sources = ConcurrentHashMap<String, MediaSource>()
  private val renewals = ConcurrentHashMap<String, CountDownLatch>()
  private val log = ArrayDeque<String>()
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
    renewals.values.forEach { it.countDown() }
  }

  /** Neue Adresse aus der App für einen angemeldeten Pfad (Antwort auf `onExpired`). */
  fun renew(path: String, uri: String, headers: Map<String, String>) {
    sources[path]?.let {
      it.uri = uri
      it.headers = headers
    }
    renewals.remove(path)?.countDown()
  }

  @Synchronized
  fun recentLog(): List<String> = log.toList()

  @Synchronized
  private fun remember(line: String) {
    log.addLast("${SimpleDateFormat("HH:mm:ss", Locale.GERMANY).format(Date())} $line")
    while (log.size > LOG_SIZE) log.removeFirst()
  }

  /** Meldet der App, dass die Adresse abgelaufen ist, und wartet auf die neue. Mehrere Anfragen teilen sich eine Meldung. */
  private fun awaitRenewal(path: String): Boolean {
    var asked = false
    val latch = renewals.computeIfAbsent(path) { asked = true; CountDownLatch(1) }
    if (asked) onExpired(path)
    return latch.await(RENEW_WAIT_S, TimeUnit.SECONDS) && sources.containsKey(path)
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
    if (source.uri.startsWith("http")) remote(path, source, range, method, out) else local(source, range, method == "HEAD", out)
  }

  private fun open(source: MediaSource, range: String): HttpURLConnection =
    (URL(source.uri).openConnection() as HttpURLConnection).apply {
      connectTimeout = CONNECT_MS
      readTimeout = READ_MS
      source.headers.forEach { (name, value) -> setRequestProperty(name, value) }
      setRequestProperty("Accept-Encoding", "identity")
      setRequestProperty("Range", range)
    }

  private fun remote(path: String, source: MediaSource, range: String?, method: String, out: OutputStream) {
    // Ohne Range bremst YouTube auf rund 31 KB/s – deshalb immer mit Bereich fragen, auch wenn das Gerät keinen nennt.
    val asked = range ?: "bytes=0-"
    var connection = open(source, asked)
    var status = connection.responseCode
    var note = ""
    // Abgelaufen oder gesperrt: Die App holt eine neue Adresse, das Gerät merkt davon nichts.
    if ((status == 403 || status == 410) && awaitRenewal(path)) {
      connection.disconnect()
      connection = open(source, asked)
      status = connection.responseCode
      note = ", neue Adresse"
    }
    try {
      val total = connection.getHeaderField("Content-Range")?.substringAfterLast('/', "")?.takeIf { it.isNotEmpty() && it != "*" }
      // Eine neue Adresse zu einer anderen Datei (andere Größe) passt nicht zu den Bytes, die das Gerät schon hat.
      val other = total != null && source.total != null && total != source.total
      if (total != null && source.total == null) source.total = total
      val answer = when {
        other -> 502
        status >= 400 -> if (status == 416) 416 else 502
        range == null -> 200
        else -> 206
      }
      remember("$method ${range ?: "ohne Bereich"} → Quelle $status$note → $answer${if (other) " (andere Datei)" else ""}")
      if (answer >= 400) return head(out, answer, "Error", emptyMap())
      val headers = media(source)
      if (range == null) {
        // Das Gerät wollte die ganze Datei: einfache Antwort ohne Content-Range.
        (total ?: connection.getHeaderField("Content-Length"))?.let { headers["Content-Length"] = it }
      } else {
        connection.getHeaderField("Content-Length")?.let { headers["Content-Length"] = it }
        connection.getHeaderField("Content-Range")?.let { headers["Content-Range"] = it }
      }
      head(out, answer, "OK", headers)
      if (method != "HEAD") connection.inputStream.use { it.copyTo(out, 64 * 1024) }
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
