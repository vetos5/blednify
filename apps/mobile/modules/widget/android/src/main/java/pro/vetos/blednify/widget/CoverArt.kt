package pro.vetos.blednify.widget

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

private const val ART_EDGE = 224
private const val MAX_BYTES = 4 * 1024 * 1024

// Keep only a digest in memory for change detection. The session's artwork URI may contain authentication.
internal fun coverKey(uri: Uri): String =
  MessageDigest.getInstance("SHA-256").digest(uri.toString().toByteArray()).joinToString("") { "%02x".format(it) }

internal fun readCover(context: Context, uri: Uri): Bitmap? {
  // Keep credentials inside this one read. Only a bounded bitmap goes to RemoteViews.
  return try {
    val bytes = when (uri.scheme) {
      "file", "content" -> context.contentResolver.openInputStream(uri)?.use(::readBounded)
      "http", "https" -> {
        val connection = URL(uri.toString()).openConnection() as HttpURLConnection
        try {
          connection.connectTimeout = 3_000
          connection.readTimeout = 3_000
          connection.instanceFollowRedirects = false
          if (connection.responseCode == 200) connection.inputStream.use(::readBounded) else null
        } finally {
          connection.disconnect()
        }
      }
      else -> null
    } ?: return null
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
    val longest = maxOf(options.outWidth, options.outHeight)
    if (longest <= 0) return null
    options.inSampleSize = Integer.highestOneBit(maxOf(1, longest / ART_EDGE))
    options.inJustDecodeBounds = false
    val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) ?: return null
    val edge = maxOf(decoded.width, decoded.height)
    if (edge <= ART_EDGE) decoded else Bitmap.createScaledBitmap(
      decoded,
      maxOf(1, decoded.width * ART_EDGE / edge),
      maxOf(1, decoded.height * ART_EDGE / edge),
      true
    )
  } catch (_: Exception) {
    null
  }
}

private fun readBounded(input: InputStream): ByteArray? {
  val output = ByteArrayOutputStream()
  val buffer = ByteArray(16 * 1024)
  while (true) {
    val count = input.read(buffer)
    if (count < 0) return output.toByteArray()
    if (output.size() + count > MAX_BYTES) return null
    output.write(buffer, 0, count)
  }
}
