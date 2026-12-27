package pro.vetos.blednify.netfiles

import java.io.BufferedInputStream
import java.io.EOFException
import java.io.InputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.SecureRandom
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

internal data class MediaFile(
    val remote: RemoteFiles, val path: String, val size: Long, val modified: Long, val mime: String,
    val reachability: (Boolean) -> Unit
)

internal class Loopback : AutoCloseable {
    private val token = ByteArray(24).also(SecureRandom()::nextBytes).joinToString("") { "%02x".format(it) }
    private val socket = ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"))
    private val workers = ThreadPoolExecutor(0, 12, 15, TimeUnit.SECONDS, SynchronousQueue())
    private val clients = ConcurrentHashMap.newKeySet<Socket>()
    private val files = ConcurrentHashMap<String, MediaFile>()

    init {
        Thread({
            while (!socket.isClosed) {
                val client = try { socket.accept() } catch (_: Exception) { break }
                clients.add(client)
                try {
                    workers.execute {
                        try { client.use(::serve) } catch (_: Exception) {
                            // The player routinely closes a response on seek. No credentials or URLs in logs.
                        } finally { clients.remove(client) }
                    }
                } catch (_: java.util.concurrent.RejectedExecutionException) {
                    clients.remove(client)
                    client.close()
                }
            }
        }, "NetFiles loopback").apply { isDaemon = true }.start()
    }

    fun url(id: String, file: MediaFile): String {
        require(id.matches(Regex("[a-zA-Z0-9_-]+")))
        files[id] = file
        return "http://127.0.0.1:${socket.localPort}/$token/$id"
    }

    fun forget(remote: RemoteFiles) {
        files.entries.removeIf { it.value.remote === remote }
    }

    fun forget(id: String) { files.remove(id) }

    private fun serve(client: Socket) {
        client.soTimeout = 3000
        val input = BufferedInputStream(client.getInputStream())
        val request = line(input).split(' ')
        val output = client.getOutputStream()
        fun headers(status: String, length: Long, extra: String = "") {
            output.write("HTTP/1.1 $status\r\nConnection: close\r\nContent-Length: $length\r\n$extra\r\n".toByteArray(Charsets.US_ASCII))
        }
        if (request.size != 3 || request[0] !in listOf("HEAD", "GET")) return headers("405 Method Not Allowed", 0)
        val path = request[1].split('/')
        val file = if (path.size == 3 && path[0].isEmpty() && path[1] == token) files[path[2]] else null
        if (file == null) return headers("404 Not Found", 0)
        var range: String? = null
        var ifRange: String? = null
        var ended = false
        repeat(64) {
            if (!ended) {
                val header = line(input)
                ended = header.isEmpty()
                when (header.substringBefore(':').lowercase()) {
                    "range" -> range = header.substringAfter(':').trim()
                    "if-range" -> ifRange = header.substringAfter(':').trim()
                }
            }
        }
        if (!ended) return headers("400 Bad Request", 0)
        val etag = "\"${file.size.toString(16)}-${file.modified.toString(16)}\""
        if (ifRange != null && ifRange != etag) range = null
        val bounds = byteRange(range, file.size)
            ?: return headers("416 Range Not Satisfiable", 0, "Content-Range: bytes */${file.size}\r\n")
        val length = bounds.last - bounds.first + 1
        val status = if (range == null) "200 OK" else "206 Partial Content"
        val common = "Accept-Ranges: bytes\r\nETag: $etag\r\nContent-Type: ${file.mime}\r\nCache-Control: no-store\r\n"
        val extra = common + if (range == null) "" else "Content-Range: bytes ${bounds.first}-${bounds.last}/${file.size}\r\n"
        if (request[0] == "HEAD" || length == 0L) return headers(status, length, extra)

        var offset = bounds.first
        var sentHeaders = false
        var tries = 0
        // One SMB request per read: a small buffer costs a round trip every few kilobytes.
        val buffer = ByteArray(256 * 1024)
        var stream: InputStream? = null
        try {
            while (offset <= bounds.last) {
                val count = try {
                    val reader = stream ?: file.remote.open(file.path, offset, bounds.last, file.size).also { stream = it }
                    reader.read(buffer, 0, minOf(buffer.size.toLong(), bounds.last - offset + 1).toInt())
                        .also { if (it <= 0) throw EOFException() }
                } catch (error: Exception) {
                    runCatching { stream?.close() }
                    stream = null
                    val reason = failure(error)
                    if (reason !in listOf("auth", "missing", "certificate", "range", "cleartext") && tries < 3) {
                        Thread.sleep(250L shl tries++)
                        continue
                    }
                    if (reason !in listOf("missing", "range")) file.reachability(false)
                    if (!sentHeaders) headers("503 Service Unavailable", 0, "X-NetFiles-Error: $reason\r\n")
                    return
                }
                if (!sentHeaders) {
                    file.reachability(true)
                    headers(status, length, extra)
                    sentHeaders = true
                }
                // A local consumer abort is distinct from a NAS error. The finally block closes the remote read.
                output.write(buffer, 0, count)
                offset += count
                tries = 0
            }
        } finally {
            runCatching { stream?.close() }
        }
    }

    override fun close() {
        socket.close()
        workers.shutdownNow()
        for (client in clients) runCatching { client.close() }
    }
}

private fun line(input: InputStream): String {
    val result = StringBuilder()
    repeat(8192) {
        val char = input.read()
        if (char < 0) throw EOFException()
        if (char == 10) return result.toString().removeSuffix("\r")
        result.append(char.toChar())
    }
    throw IllegalArgumentException("oversized HTTP header")
}

internal fun byteRange(header: String?, size: Long): LongRange? {
    if (header == null) return 0L until size
    if (size <= 0) return null
    val match = Regex("^bytes=(\\d*)-(\\d*)$").matchEntire(header) ?: return null
    val (first, last) = match.destructured
    if (first.isEmpty()) {
        val count = last.toLongOrNull()?.takeIf { it > 0 } ?: return null
        return (size - minOf(size, count)) until size
    }
    val start = first.toLongOrNull()?.takeIf { it < size } ?: return null
    val end = if (last.isEmpty()) size - 1 else last.toLongOrNull() ?: return null
    return if (end < start) null else start..minOf(end, size - 1)
}
