package pro.vetos.blednify.receive

import java.io.InputStream
import java.net.URLDecoder
import java.security.MessageDigest
import java.security.SecureRandom

private val audio = setOf("mp3", "flac", "m4a", "mp4", "aac", "ec3", "eac3", "ogg", "oga", "opus", "wav", "webm", "aif", "aiff")
private val images = setOf("jpg", "jpeg", "png", "webp")
private val textFiles = setOf("txt", "lrc", "m3u", "m3u8", "pls", "xspf", "cue")
private val reserved = Regex("""(?i)(con|prn|aux|nul|clock\$|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])""")

// X-Path is encodeURIComponent(relativePath). Decode exactly once, before checking every segment.
internal fun uploadPath(encoded: String): String {
    val path = URLDecoder.decode(encoded.replace("+", "%2B"), "UTF-8")
    require(path.toByteArray().size <= 1024 && path.count { it == '/' } < 32)
    for (part in path.split('/')) {
        require(part.isNotBlank() && part.toByteArray().size <= 255)
        require(!part.startsWith('.') && !part.endsWith('.') && part == part.trim())
        require(!reserved.matches(part.substringBefore('.').trimEnd()))
        require(part.none { it.isISOControl() || it in "\\:\"<>|?*\uFFFD" || it in '\u202a'..'\u202e' })
    }
    return path
}

internal fun sizeLimit(path: String): Long = when (path.substringAfterLast('/').substringAfterLast('.', "").lowercase()) {
    in audio -> 2048L shl 20
    in images -> 32L shl 20
    in textFiles -> 4L shl 20
    else -> 0L
}

internal data class Request(val route: String, val headers: Map<String, String>, val length: Long)

internal fun request(input: InputStream, host: String): Request {
    var budget = 16 * 1024
    fun line(): String {
        val result = StringBuilder()
        while (--budget > 0 && result.length <= 4096) {
            val c = input.read()
            if (c == 13) {
                require(input.read() == 10)
                budget--
                return result.toString()
            }
            require(c in 32..126)
            result.append(c.toChar())
        }
        error("Oversized headers")
    }
    val route = when (line()) {
        "GET / HTTP/1.1" -> "/"
        "POST /pair HTTP/1.1" -> "/pair"
        "POST /file HTTP/1.1" -> "/file"
        "POST /finish HTTP/1.1" -> "/finish"
        else -> error("Unknown route")
    }
    val headers = mutableMapOf<String, String>()
    while (true) {
        val field = line()
        if (field.isEmpty()) break
        val key = field.substringBefore(':').lowercase()
        require(headers.size < 64 && ':' in field && key.matches(Regex("[a-z0-9-]+")))
        require(headers.put(key, field.substringAfter(':').trim()) == null)
    }
    require(headers["host"] == host && "transfer-encoding" !in headers && "expect" !in headers)
    if (route != "/" || "origin" in headers) require(headers["origin"] == "http://$host")
    val raw = headers["content-length"] ?: "0"
    require(raw.matches(Regex("[0-9]{1,12}")))
    val length = raw.toLong()
    require(if (route == "/file") length > 0 else length == 0L)
    return Request(route, headers, length)
}

internal class Pairing {
    private val random = SecureRandom()
    val code = random.nextInt(1_000_000).toString().padStart(6, '0')
    private var attempts = 5
    private var token: String? = null
    val locked get() = attempts == 0

    fun pair(value: String): String? {
        if (locked) return null
        if (!MessageDigest.isEqual(code.toByteArray(), value.toByteArray())) {
            attempts--
            return null
        }
        return ByteArray(32).also(random::nextBytes).joinToString("") { "%02x".format(it) }.also { token = it }
    }

    fun authorized(value: String): Boolean =
        token?.let { MessageDigest.isEqual(it.toByteArray(), value.toByteArray()) } == true
}
