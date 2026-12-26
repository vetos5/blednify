package pro.vetos.blednify.cast

import android.content.ContentResolver
import android.net.Uri
import java.io.BufferedInputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URI
import java.util.UUID
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

internal class CastRelay(
    local: InetAddress,
    private val receiver: InetAddress,
    private val resolver: ContentResolver,
) : AutoCloseable {
    private data class Source(val uri: String, val mime: String, val headers: Map<String, String>)
    private val sources = ConcurrentHashMap<String, Source>()
    private val clients = ConcurrentHashMap.newKeySet<Socket>()
    private val listener = ServerSocket().apply { bind(InetSocketAddress(local, 0)) }
    private val workers = ThreadPoolExecutor(4, 4, 0, TimeUnit.SECONDS, ArrayBlockingQueue(8))
    private val base = URI("http", null, local.hostAddress, listener.localPort, null, null, null).toASCIIString()

    init {
        Thread({
            while (!listener.isClosed) {
                val socket = runCatching { listener.accept() }.getOrNull() ?: break
                if (socket.inetAddress != receiver || sources.isEmpty()) {
                    socket.close()
                    continue
                }
                clients.add(socket)
                try {
                    workers.execute {
                        try { socket.use(::serve) } catch (_: Exception) { /* Receiver disconnected. */ }
                        finally { clients.remove(socket) }
                    }
                } catch (_: java.util.concurrent.RejectedExecutionException) {
                    clients.remove(socket)
                    socket.close()
                }
            }
        }, "Cast relay accept").apply { isDaemon = true; start() }
    }

    fun expose(uri: String, mime: String, headers: Map<String, String>): String {
        require(uri.substringBefore(':') in setOf("file", "content", "http", "https"))
        require(mime.matches(Regex("[a-zA-Z0-9.+-]+/[a-zA-Z0-9.+-]+")))
        val id = "/" + UUID.randomUUID()
        sources[id] = Source(uri, mime, headers)
        return base + id
    }

    fun revoke(url: String) {
        if (url.startsWith(base)) sources.remove(url.removePrefix(base))
    }

    private fun serve(client: Socket) {
        client.soTimeout = 5_000
        val input = BufferedInputStream(client.getInputStream())
        val request = line(input).split(' ')
        val method = request.firstOrNull() ?: return
        val source = sources[request.getOrNull(1)]
        var range: String? = null
        var ended = false
        for (i in 0 until 80) {
            val header = line(input)
            if (header.isEmpty()) { ended = true; break }
            if (header.substringBefore(':').equals("Range", true)) range = header.substringAfter(':').trim()
        }
        if (!ended) return
        val output = client.getOutputStream()
        fun headers(code: String, length: Long?, contentRange: String? = null, acceptRanges: String = "bytes") {
            output.write(buildString {
                append("HTTP/1.1 $code\r\nConnection: close\r\nCache-Control: no-store\r\n")
                append("Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n")
                append("Access-Control-Allow-Headers: Range\r\nAccess-Control-Allow-Private-Network: true\r\n")
                append("Access-Control-Expose-Headers: Accept-Ranges, Content-Length, Content-Range\r\n")
                append("Accept-Ranges: $acceptRanges\r\n")
                if (source != null) append("Content-Type: ${source.mime}\r\n")
                if (length != null) append("Content-Length: $length\r\n")
                if (contentRange != null) append("Content-Range: $contentRange\r\n")
                append("\r\n")
            }.toByteArray(Charsets.US_ASCII))
        }
        if (source == null) return headers("404 Not Found", 0)
        if (method == "OPTIONS") return headers("204 No Content", null)
        if (method != "HEAD" && method != "GET") return headers("405 Method Not Allowed", 0)
        if (range != null && !range.matches(RANGE)) return headers("400 Bad Request", 0)
        if (source.uri.startsWith("http")) {
            val upstream = URI(source.uri).toURL().openConnection() as HttpURLConnection
            try {
                upstream.instanceFollowRedirects = false
                upstream.connectTimeout = 8_000
                upstream.readTimeout = 30_000
                upstream.requestMethod = method
                source.headers.forEach(upstream::setRequestProperty)
                upstream.setRequestProperty("Accept-Encoding", "identity")
                range?.let { upstream.setRequestProperty("Range", it) }
                val code = when (upstream.responseCode) {
                    200 -> "200 OK"
                    206 -> "206 Partial Content"
                    416 -> "416 Range Not Satisfiable"
                    else -> return headers("502 Bad Gateway", 0)
                }
                val failed = upstream.responseCode == 416
                headers(code, if (failed) 0 else upstream.contentLengthLong.takeIf { it >= 0 },
                    upstream.getHeaderField("Content-Range"), upstream.getHeaderField("Accept-Ranges") ?: "none")
                if (method == "GET" && !failed) upstream.inputStream.use { it.copyTo(output) }
            } finally {
                upstream.disconnect()
            }
            return
        }

        val uri = Uri.parse(source.uri)
        val asset = resolver.openAssetFileDescriptor(uri, "r") ?: return headers("404 Not Found", 0)
        asset.use {
            val size = asset.length
            if (size < 0) return headers("502 Bad Gateway", 0)
            val slice = resolveRange(range, size) ?: return headers("416 Range Not Satisfiable", 0, "bytes */$size")
            val count = if (slice.isEmpty()) 0 else slice.last - slice.first + 1
            if (range == null) headers("200 OK", count)
            else headers("206 Partial Content", count, "bytes ${slice.first}-${slice.last}/$size")
            if (method == "HEAD") return
            asset.createInputStream().use { stream ->
                var skip = slice.first
                while (skip > 0) {
                    val skipped = stream.skip(skip)
                    if (skipped <= 0) return
                    skip -= skipped
                }
                val buffer = ByteArray(64 * 1024)
                var remaining = count
                while (remaining > 0) {
                    val read = stream.read(buffer, 0, minOf(buffer.size.toLong(), remaining).toInt())
                    if (read <= 0) break
                    output.write(buffer, 0, read)
                    remaining -= read
                }
            }
        }
    }

    override fun close() {
        runCatching { listener.close() }
        clients.forEach { runCatching { it.close() } }
        workers.shutdownNow()
        sources.clear()
    }

    companion object {
        private val RANGE = Regex("bytes=(\\d*)-(\\d*)", RegexOption.IGNORE_CASE)

        private fun resolveRange(value: String?, size: Long): LongRange? {
            if (value == null) return 0L until size
            if (size == 0L) return null
            val groups = RANGE.matchEntire(value)?.groupValues ?: return null
            if (groups[1].isEmpty()) {
                val suffix = groups[2].toLongOrNull()?.takeIf { it > 0 } ?: return null
                return (size - suffix).coerceAtLeast(0) until size
            }
            val start = groups[1].toLongOrNull() ?: return null
            val end = if (groups[2].isEmpty()) size - 1 else (groups[2].toLongOrNull() ?: return null).coerceAtMost(size - 1)
            return if (start <= end) start..end else null
        }

        private fun line(input: InputStream): String {
            val line = StringBuilder()
            while (line.length < 4096) {
                val value = input.read()
                if (value < 0 || value == 10) return line.toString().trimEnd('\r')
                line.append(value.toChar())
            }
            throw java.io.IOException("Cast request header too long")
        }
    }
}
