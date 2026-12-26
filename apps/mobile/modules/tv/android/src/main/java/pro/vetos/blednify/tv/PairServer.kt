package pro.vetos.blednify.tv

import java.io.BufferedInputStream
import java.io.InputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * The TV's pairing page: one HTML page and one POST, for devices on the same local network only. It runs while the
 * setup screen is shown and stops itself after ten minutes. It knows nothing about what it carries: the body goes to
 * JavaScript, which decrypts and checks it, and its answer goes back.
 */
object PairServer {
  private const val MAX_HEAD = 8 * 1024
  private const val MAX_BODY = 4 * 1024
  private const val LIFETIME_MS = 10 * 60 * 1000L

  private class Waiting(val latch: CountDownLatch = CountDownLatch(1), var status: Int = 504, var body: String = "")

  private var socket: ServerSocket? = null
  private var pool = Executors.newFixedThreadPool(3)
  private val waiting = ConcurrentHashMap<Int, Waiting>()
  private val ids = AtomicInteger()

  @Synchronized
  fun start(html: String, onPair: (Int, String) -> Unit): Int {
    stop()
    val server = ServerSocket(0, 8)
    socket = server
    pool = Executors.newFixedThreadPool(3)
    val workers = pool
    Thread {
      val deadline = System.currentTimeMillis() + LIFETIME_MS
      server.soTimeout = 1000
      while (!server.isClosed && System.currentTimeMillis() < deadline) {
        val client = try {
          server.accept()
        } catch (e: java.net.SocketTimeoutException) {
          continue
        } catch (e: Exception) {
          break
        }
        try {
          workers.execute { serve(client, html, onPair) }
        } catch (e: Exception) {
          client.close()
        }
      }
      runCatching { server.close() }
    }.apply { isDaemon = true }.start()
    return server.localPort
  }

  @Synchronized
  fun stop() {
    runCatching { socket?.close() }
    socket = null
    // Lets an answer already on its way leave.
    pool.shutdown()
  }

  fun answer(id: Int, status: Int, body: String) {
    val entry = waiting[id] ?: return
    entry.status = status
    entry.body = body
    entry.latch.countDown()
  }

  private fun local(address: InetAddress) = address.isSiteLocalAddress || address.isLinkLocalAddress || address.isLoopbackAddress

  private fun serve(client: Socket, html: String, onPair: (Int, String) -> Unit) {
    client.use { s ->
      runCatching {
        s.soTimeout = 8000
        if (!local(s.inetAddress)) return
        val input = BufferedInputStream(s.getInputStream())
        val head = readHead(input) ?: return
        val lines = head.split("\r\n")
        val request = lines.first().split(" ")
        if (request.size < 2) return
        val method = request[0]
        val path = request[1].substringBefore('?')
        val headers = lines.drop(1).mapNotNull {
          val at = it.indexOf(':')
          if (at > 0) it.substring(0, at).trim().lowercase() to it.substring(at + 1).trim() else null
        }.toMap()
        when {
          method == "GET" && path == "/" -> reply(s, 200, "text/html; charset=utf-8", html)
          method == "POST" && path == "/pair" -> {
            val length = headers["content-length"]?.toIntOrNull() ?: return reply(s, 411, "text/plain", "")
            if (length <= 0 || length > MAX_BODY) return reply(s, 413, "text/plain", "")
            val body = ByteArray(length)
            var got = 0
            while (got < length) {
              val n = input.read(body, got, length - got)
              if (n < 0) return
              got += n
            }
            val id = ids.incrementAndGet()
            val entry = Waiting()
            waiting[id] = entry
            onPair(id, String(body, Charsets.UTF_8))
            entry.latch.await(40, TimeUnit.SECONDS)
            waiting.remove(id)
            reply(s, entry.status, "application/json", entry.body)
          }
          else -> reply(s, 404, "text/plain", "")
        }
      }
    }
  }

  private fun readHead(input: InputStream): String? {
    val head = StringBuilder()
    while (head.length < MAX_HEAD) {
      val b = input.read()
      if (b < 0) return null
      head.append(b.toChar())
      if (head.endsWith("\r\n\r\n")) return head.dropLast(4).toString()
    }
    return null
  }

  private fun reply(s: Socket, status: Int, type: String, body: String) {
    val bytes = body.toByteArray(Charsets.UTF_8)
    val head = "HTTP/1.1 $status ${if (status < 400) "OK" else "Error"}\r\n" +
      "Content-Type: $type\r\nContent-Length: ${bytes.size}\r\nCache-Control: no-store\r\n" +
      "Referrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nConnection: close\r\n\r\n"
    s.getOutputStream().apply {
      write(head.toByteArray(Charsets.US_ASCII))
      write(bytes)
      flush()
    }
  }
}
