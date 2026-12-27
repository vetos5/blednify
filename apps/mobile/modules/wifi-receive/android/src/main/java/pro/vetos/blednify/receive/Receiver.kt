package pro.vetos.blednify.receive

import pro.vetos.blednify.netfiles.LocalListener
import java.io.File
import java.io.InputStream
import java.net.InetAddress
import java.net.Socket
import java.util.Timer
import java.util.UUID
import kotlin.concurrent.schedule

/** One sender and one writer. Only sealed batches are visible to the JS folder importer. */
internal class Receiver(
    address: InetAddress,
    private val root: File,
    private val page: ByteArray,
    private val onLan: () -> Boolean,
    private val awake: () -> AutoCloseable,
    private val ready: (File) -> Unit,
    private val stopped: (String) -> Unit,
    private val now: () -> Long = { System.nanoTime() / 1_000_000 },
) {
    private val pairing = Pairing()
    val code get() = pairing.code
    private var batch: File? = null
    private var bytes = 0L
    private var count = 0
    private var active: Socket? = null
    private var closed = false
    @Volatile private var last = now()
    private val listener = LocalListener(address, 6, ::serve)
    private val host = "${address.hostAddress}:${listener.port}"
    val url = "http://$host/"
    private val timer = Timer("Wi-Fi receive", true)

    init {
        timer.schedule(1000, 1000) { checkNetwork() }
    }

    @Synchronized fun checkNetwork() {
        if (!onLan()) stop("network", true)
        else if (now() - last >= 600_000) stop("idle", true)
    }

    @Synchronized fun stop(reason: String = "closed", abort: Boolean = false) {
        if (closed) {
            if (abort) active?.close()
            return
        }
        closed = true
        if (active == null || abort) timer.cancel()
        listener.stopExcept(if (abort) null else active)
        if (active == null) seal()
        stopped(reason)
    }

    private fun seal() {
        val dir = batch ?: return
        batch = null
        bytes = 0
        count = 0
        ready(dir)
    }

    private fun serve(client: Socket) {
        client.soTimeout = 5000
        val input = client.getInputStream().buffered()
        fun reply(status: Int, body: ByteArray = byteArrayOf()) {
            val type = if (body === page) "text/html" else "text/plain"
            val output = client.getOutputStream()
            output.write(("HTTP/1.1 $status Response\r\nConnection: close\r\nCache-Control: no-store\r\n" +
                "Referrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\n" +
                "Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; " +
                "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'\r\n" +
                "Content-Type: $type; charset=utf-8\r\nContent-Length: ${body.size}\r\n\r\n").toByteArray())
            output.write(body)
        }
        val req = runCatching { request(input, host) }.getOrElse { return reply(400) }
        checkNetwork()
        if (client.isClosed) return
        if (req.route == "/") return reply(200, page)
        var token: String? = null
        val status = synchronized(this) {
            when {
                closed -> 410
                active != null -> 409
                req.route == "/pair" -> {
                    token = pairing.pair(req.headers["x-code"].orEmpty())
                    when {
                        pairing.locked -> 429
                        token == null -> 403
                        else -> { seal(); last = now(); 200 }
                    }
                }
                !pairing.authorized(req.headers["x-session"].orEmpty()) -> 401
                req.route == "/finish" -> { seal(); last = now(); 204 }
                else -> { active = client; 0 }
            }
        }
        if (status != 0) {
            reply(status, token?.toByteArray() ?: byteArrayOf())
            if (req.length > 0) drain(client, input)
            return
        }
        val result = try {
            client.soTimeout = 30_000
            receive(req, input)
        } catch (_: Exception) {
            500
        } finally {
            synchronized(this) {
                active = null
                if (closed) {
                    timer.cancel()
                    seal()
                }
            }
        }
        reply(result)
        if (result != 201) drain(client, input)
    }

    /** Closing with unread data resets the connection, and the browser loses the answer that says why. */
    private fun drain(client: Socket, input: InputStream) {
        client.shutdownOutput()
        client.soTimeout = 1000
        val buffer = ByteArray(64 * 1024)
        val until = now() + 3000
        while (now() < until && input.read(buffer) > 0) Unit
    }

    private fun receive(req: Request, input: InputStream): Int {
        val path = runCatching { uploadPath(req.headers.getValue("x-path")) }.getOrElse { return 400 }
        val limit = sizeLimit(path)
        if (limit == 0L) return 415
        if (req.length > limit || count >= 10000) return 413
        // Reserve room for both staging and the importer's private copy.
        if (root.usableSpace < bytes + 2 * req.length + (64L shl 20)) return 507
        val dir = batch ?: File(root, UUID.randomUUID().toString())
        val dest = File(dir, path)
        if (dest.exists()) return 409
        val temp = File.createTempFile("upload", ".part", root)
        try {
            awake().use {
                temp.outputStream().use { out ->
                    val buffer = ByteArray(64 * 1024)
                    var left = req.length
                    while (left > 0) {
                        val n = input.read(buffer, 0, minOf(left, buffer.size.toLong()).toInt())
                        if (n <= 0) return 400
                        out.write(buffer, 0, n)
                        left -= n
                        last = now()
                    }
                }
                dest.parentFile!!.mkdirs()
                if (!temp.renameTo(dest)) return 500
                batch = dir
                bytes += req.length
                count++
                return 201
            }
        } finally {
            temp.delete()
        }
    }
}
