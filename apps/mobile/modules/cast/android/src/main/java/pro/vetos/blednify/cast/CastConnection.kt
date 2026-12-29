package pro.vetos.blednify.cast

import org.json.JSONObject
import java.io.Closeable
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.security.cert.X509Certificate
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import javax.net.ssl.X509TrustManager

internal const val CONNECTION = "urn:x-cast:com.google.cast.tp.connection"
internal const val HEARTBEAT = "urn:x-cast:com.google.cast.tp.heartbeat"
internal const val RECEIVER = "urn:x-cast:com.google.cast.receiver"
internal const val MEDIA = "urn:x-cast:com.google.cast.media"
internal const val DEFAULT_RECEIVER = "CC1AD845"

internal class CastConnection(
    address: InetAddress,
    port: Int,
    private val event: (String, JSONObject) -> Unit,
    private val lost: () -> Unit,
    socketFactory: () -> Socket = { Socket() },
) : Closeable {
    private val sender = "sender-${UUID.randomUUID()}"
    private val socket = open(address, port, socketFactory)
    val localAddress: InetAddress get() = socket.localAddress
    private val output = DataOutputStream(socket.outputStream)
    private val input = DataInputStream(socket.inputStream)
    private data class Request(val namespace: String, val target: String, val reply: CompletableFuture<JSONObject>)
    private val pending = ConcurrentHashMap<Int, Request>()
    private val sequence = AtomicInteger()
    private val closed = AtomicBoolean()
    private val io = Executors.newScheduledThreadPool(2)
    @Volatile private var lastPong = System.nanoTime()
    @Volatile private var transport = "receiver-0"
    @Volatile private var receiverSession: String? = null
    @Volatile private var mediaSession: Int? = null

    init {
        io.execute {
            try {
                while (!closed.get()) receive()
            } catch (_: Exception) {
                fail()
            }
        }
        io.scheduleAtFixedRate({
            try {
                if (System.nanoTime() - lastPong > TimeUnit.SECONDS.toNanos(15)) throw IOException("Cast heartbeat timed out")
                send(HEARTBEAT, "receiver-0", message("PING"))
            } catch (_: Exception) { fail() }
        }, 5, 5, TimeUnit.SECONDS)
    }

    fun launch(existingSession: String? = null, appId: String = DEFAULT_RECEIVER): String {
        send(CONNECTION, "receiver-0", message("CONNECT"))
        val initial = request(RECEIVER, "receiver-0", message("GET_STATUS"))
        val initialApps = initial.optJSONObject("status")?.optJSONArray("applications")
        val running = (0 until (initialApps?.length() ?: 0)).any {
            initialApps?.optJSONObject(it)?.optString("appId") == appId
        }
        val status = if (existingSession == null && !running) {
            request(RECEIVER, "receiver-0", message("LAUNCH").put("appId", appId), 25)
        } else initial
        val apps = status.optJSONObject("status")?.optJSONArray("applications")
        val app = (0 until (apps?.length() ?: 0)).mapNotNull { apps?.optJSONObject(it) }
            .firstOrNull { it.optString("appId") == appId &&
                (existingSession == null || it.optString("sessionId") == existingSession) }
            ?: throw IOException("Cast receiver is unavailable")
        transport = app.getString("transportId")
        val session = app.getString("sessionId")
        receiverSession = session
        send(CONNECTION, transport, message("CONNECT"))
        return session
    }

    fun load(media: JSONObject, seconds: Double, autoplay: Boolean) =
        request(MEDIA, transport, message("LOAD").put("media", media).put("currentTime", seconds).put("autoplay", autoplay), 30)

    fun command(type: String, arg: Double? = null): JSONObject {
        if (type == "SET_VOLUME") return request(RECEIVER, "receiver-0", message(type)
            .put("volume", JSONObject().put("level", arg)))
        val body = message(type)
        // A receiver between two songs refuses the id of the one before; without it, it answers for whatever it has.
        if (type != "GET_STATUS") mediaSession?.let { body.put("mediaSessionId", it) }
        if (type == "SEEK") body.put("currentTime", arg)
        return request(MEDIA, transport, body)
    }

    fun stopOwned(owner: String) {
        val status = command("GET_STATUS").optJSONArray("status")?.optJSONObject(0) ?: return
        // A receiver still fetching a song (Google TVs take seconds) says IDLE and takes no media command, yet it will
        // play the song. Closing the receiver is what stops that.
        val extended = status.optJSONObject("extendedStatus")
        val loading = extended?.optString("playerState") == "LOADING" || status.has("loadingItemId")
        if (!loading && status.optString("playerState") == "IDLE") return
        // While loading, the new song is under `extendedStatus`; `media` may be absent or still the one before.
        val media = if (loading) extended?.optJSONObject("media") else status.optJSONObject("media")
        val marker = media?.optJSONObject("customData")?.optString("owner")
        if (marker != owner && !(loading && media == null)) throw IOException("Cast playback belongs to another sender")
        if (loading) {
            val session = receiverSession ?: return
            receiverSession = null // closing it ourselves is not a lost connection
            request(RECEIVER, "receiver-0", message("STOP").put("sessionId", session))
        } else {
            request(MEDIA, transport, message("STOP").put("mediaSessionId", status.getInt("mediaSessionId")))
        }
    }

    fun queueNext(media: JSONObject, remove: Int?): JSONObject {
        val session = mediaSession ?: throw IOException("Cast media is unavailable")
        if (remove != null) removeNext(remove)
        val item = JSONObject().put("media", media).put("autoplay", true).put("preloadTime", 15)
        return request(MEDIA, transport, message("QUEUE_INSERT").put("mediaSessionId", session)
            .put("items", org.json.JSONArray().put(item)))
    }

    fun removeNext(id: Int) {
        val session = mediaSession ?: return
        request(MEDIA, transport, message("QUEUE_REMOVE").put("mediaSessionId", session)
            .put("itemIds", org.json.JSONArray().put(id)))
    }

    private fun receive() {
        val frame = CastFrame.read(input) ?: return
        if (frame.destination != sender && frame.destination != "*") return
        val data = JSONObject(frame.payload)
        when (frame.namespace) {
            HEARTBEAT -> when (data.optString("type")) {
                "PING" -> send(HEARTBEAT, frame.source, message("PONG"))
                "PONG" -> lastPong = System.nanoTime()
            }
            MEDIA -> if (frame.source == transport && data.optString("type") == "MEDIA_STATUS") {
                val status = data.optJSONArray("status")?.optJSONObject(0)
                mediaSession = status?.optInt("mediaSessionId")
            }
            CONNECTION -> if (data.optString("type") == "CLOSE") throw IOException("Cast channel closed")
        }
        pending[data.optInt("requestId")]?.let {
            if (it.namespace == frame.namespace && it.target == frame.source) it.reply.complete(data)
        }
        if (frame.namespace == RECEIVER && data.optString("type") == "RECEIVER_STATUS") {
            val session = receiverSession
            val apps = data.optJSONObject("status")?.optJSONArray("applications")
            if (session != null && (0 until (apps?.length() ?: 0)).none { apps?.optJSONObject(it)?.optString("sessionId") == session }) {
                throw IOException("Cast receiver closed")
            }
        }
        event(frame.namespace, data)
    }

    private fun request(namespace: String, target: String, body: JSONObject, timeout: Long = 8): JSONObject {
        check(!closed.get()) { "Cast connection closed" }
        val id = sequence.incrementAndGet()
        val result = CompletableFuture<JSONObject>()
        pending[id] = Request(namespace, target, result)
        try {
            send(namespace, target, body.put("requestId", id))
            val reply = result.get(timeout, TimeUnit.SECONDS)
            if (reply.optString("type") in setOf("INVALID_REQUEST", "INVALID_PLAYER_STATE", "LOAD_FAILED", "LOAD_CANCELLED", "LAUNCH_ERROR")) {
                throw IOException("Cast receiver refused ${body.optString("type")}")
            }
            return reply
        } finally {
            pending.remove(id)
        }
    }

    @Synchronized private fun send(namespace: String, target: String, body: JSONObject) =
        CastFrame(sender, target, namespace, body.toString()).write(output)

    private fun fail() {
        if (shutdown()) lost()
    }

    private fun shutdown(): Boolean {
        if (!closed.compareAndSet(false, true)) return false
        runCatching { socket.close() }
        pending.values.forEach { it.reply.completeExceptionally(IOException("Cast connection closed")) }
        io.shutdownNow()
        return true
    }

    override fun close() { shutdown() }

    companion object {
        private fun message(type: String) = JSONObject().put("type", type)

        private fun open(address: InetAddress, port: Int, socketFactory: () -> Socket): SSLSocket {
            // Cast discovery supplies a local endpoint, not a PKI name. This trust manager is used only here.
            val trust = object : X509TrustManager {
                override fun getAcceptedIssuers() = emptyArray<X509Certificate>()
                override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) = Unit
                override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) = Unit
            }
            val tls = SSLContext.getInstance("TLS").apply { init(null, arrayOf(trust), null) }
            val plain = socketFactory()
            try {
                plain.connect(InetSocketAddress(address, port), 5_000)
                val socket = tls.socketFactory.createSocket(plain, address.hostAddress, port, true) as SSLSocket
                socket.soTimeout = 8_000
                socket.startHandshake()
                socket.soTimeout = 0
                return socket
            } catch (error: Exception) {
                plain.close()
                throw error
            }
        }
    }
}
