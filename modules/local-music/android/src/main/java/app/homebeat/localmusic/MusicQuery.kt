package app.homebeat.localmusic

import android.content.ContentResolver
import android.content.ContentUris
import android.net.Uri
import android.os.Build
import android.provider.MediaStore

private val ALBUM_ART: Uri = Uri.parse("content://media/external/audio/albumart")

/**
 * Alle Musikdateien aus Androids Mediathek. Android hat die Tags schon gelesen, deshalb genügt eine Abfrage
 * statt jede Datei zu öffnen. IS_MUSIC lässt Klingeltöne, Benachrichtigungen und Hörbücher weg.
 */
internal fun queryMusic(resolver: ContentResolver): List<Map<String, Any?>> {
  val scoped = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
  // Ab Android 10 gehört die SD-Karte nur über VOLUME_EXTERNAL sicher dazu.
  val collection =
    if (scoped) MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL) else MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
  // Vor Android 10 gibt es RELATIVE_PATH nicht, dort steht der ganze Pfad samt Dateiname in DATA.
  @Suppress("DEPRECATION")
  val pathColumn = if (scoped) MediaStore.MediaColumns.RELATIVE_PATH else MediaStore.MediaColumns.DATA
  val columns = mutableListOf(
    MediaStore.Audio.Media._ID,
    MediaStore.Audio.Media.TITLE,
    MediaStore.Audio.Media.ARTIST,
    MediaStore.Audio.Media.ALBUM,
    MediaStore.Audio.Media.ALBUM_ID,
    "duration",
    MediaStore.Audio.Media.TRACK,
    MediaStore.Audio.Media.DISPLAY_NAME,
    pathColumn
  )
  if (scoped) columns.add(MediaStore.MediaColumns.VOLUME_NAME)
  val songs = mutableListOf<Map<String, Any?>>()
  resolver.query(collection, columns.toTypedArray(), "${MediaStore.Audio.Media.IS_MUSIC} != 0", null, null)?.use { cursor ->
    while (cursor.moveToNext()) {
      val fileName = cursor.getString(7) ?: continue
      val path = cursor.getString(8) ?: ""
      // Gleicher Pfad auf Handyspeicher und SD-Karte: Die Karte bekommt ihren Namen davor.
      val folder = when {
        !scoped -> path.substringBeforeLast('/', "") + "/"
        cursor.getString(9) == MediaStore.VOLUME_EXTERNAL_PRIMARY -> path
        else -> "${cursor.getString(9)}/$path"
      }
      songs.add(
        mapOf(
          "uri" to ContentUris.withAppendedId(collection, cursor.getLong(0)).toString(),
          "title" to cursor.getString(1),
          "artist" to cursor.getString(2)?.takeUnless { it == MediaStore.UNKNOWN_STRING },
          "album" to cursor.getString(3)?.takeUnless { it == MediaStore.UNKNOWN_STRING },
          "artworkUrl" to ContentUris.withAppendedId(ALBUM_ART, cursor.getLong(4)).toString(),
          "durationMs" to cursor.getLong(5).toDouble(),
          "trackNo" to cursor.getInt(6),
          "fileName" to fileName,
          "folder" to folder
        )
      )
    }
  }
  return songs
}
