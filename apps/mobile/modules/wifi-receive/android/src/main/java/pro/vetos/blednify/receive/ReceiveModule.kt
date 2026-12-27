package pro.vetos.blednify.receive

import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.net.Inet4Address
import java.util.concurrent.CompletableFuture

class ReceiveModule : Module() {
    private val context get() = requireNotNull(appContext.reactContext).applicationContext
    private lateinit var cleanup: CompletableFuture<Void>
    private var session: Pair<String, Receiver>? = null
    private lateinit var root: File

    override fun definition() = ModuleDefinition {
        Name("WifiReceive")
        Events("batch", "stopped")
        OnCreate {
            root = File(context.cacheDir, "wifi-receive")
            // A killed process cannot run finally. Reap its private staging area on next app launch.
            cleanup = CompletableFuture.runAsync { root.deleteRecursively() }
        }
        Function("requiresPermission") {
            Build.VERSION.SDK_INT >= 37 && context.applicationInfo.targetSdkVersion >= 37
        }
        AsyncFunction("start") { id: String ->
            synchronized(this@ReceiveModule) {
                session?.second?.stop()
                val receiver = open(id)
                session = receiver?.let { id to it }
                receiver?.let { mapOf("url" to it.url, "code" to it.code) }
            }
        }
        AsyncFunction("stop") { id: String ->
            synchronized(this@ReceiveModule) {
                if (session?.first == id) {
                    session?.second?.stop()
                    session = null
                }
            }
        }
        OnDestroy {
            synchronized(this@ReceiveModule) { session?.second?.stop(abort = true) }
        }
    }

    private fun open(id: String): Receiver? {
        cleanup.get()
        check(root.isDirectory || root.mkdirs())
        val app = context
        val cm = app.getSystemService(ConnectivityManager::class.java)
        val network = cm.activeNetwork ?: return null
        fun lanAddress(): Inet4Address? {
            if (cm.activeNetwork != network) return null
            val caps = cm.getNetworkCapabilities(network) ?: return null
            if (!caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN) ||
                caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN) ||
                caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ||
                !(caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
                    caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))) return null
            return cm.getLinkProperties(network)?.linkAddresses?.map { it.address }
                ?.filterIsInstance<Inet4Address>()?.firstOrNull { it.isSiteLocalAddress }
        }
        val address = lanAddress() ?: return null
        val power = app.getSystemService(PowerManager::class.java)
        return Receiver(address, root, app.assets.open("receive.html").use { it.readBytes() },
            onLan = { runCatching { lanAddress() == address }.getOrDefault(false) },
            awake = {
                val lock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Blednify:Receive")
                lock.acquire(30 * 60_000L)
                AutoCloseable { if (lock.isHeld) lock.release() }
            },
            ready = { dir -> sendEvent("batch", mapOf("uri" to Uri.fromFile(dir).toString())) },
            stopped = { reason -> sendEvent("stopped", mapOf("id" to id, "reason" to reason)) },
            now = SystemClock::elapsedRealtime,
        )
    }
}
