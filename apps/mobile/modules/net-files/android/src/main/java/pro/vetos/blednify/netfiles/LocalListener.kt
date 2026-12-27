package pro.vetos.blednify.netfiles

import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/** No queued connections. Close interrupts blocked reads, except a transfer explicitly left to drain. */
class LocalListener(address: InetAddress, limit: Int, serve: (Socket) -> Unit) : AutoCloseable {
    private val socket = ServerSocket(0, 16, address)
    val port get() = socket.localPort
    private val workers = ThreadPoolExecutor(0, limit, 15, TimeUnit.SECONDS, SynchronousQueue())
    private val clients = ConcurrentHashMap.newKeySet<Socket>()

    init {
        Thread({
            while (!socket.isClosed) {
                val client = try { socket.accept() } catch (_: Exception) { break }
                clients.add(client)
                if (socket.isClosed) { client.close(); clients.remove(client); break }
                try {
                    workers.execute {
                        try { client.use(serve) } catch (_: Exception) {
                            // Client disconnected. No credentials or URLs in logs.
                        } finally { clients.remove(client) }
                    }
                } catch (_: java.util.concurrent.RejectedExecutionException) {
                    clients.remove(client)
                    client.close()
                }
            }
        }, "Blednify HTTP").apply { isDaemon = true }.start()
    }

    override fun close() = stopExcept(null)

    fun stopExcept(active: Socket?) {
        socket.close()
        workers.shutdown()
        for (client in clients) if (client !== active) runCatching { client.close() }
    }
}
