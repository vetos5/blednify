package pro.vetos.blednify.cast

import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.PowerManager
import android.os.ext.SdkExtensions
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject
import java.net.Inet6Address
import java.net.InetAddress
import java.net.Socket
import java.util.concurrent.Executors
import java.util.concurrent.ExecutorService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.asCoroutineDispatcher

@Suppress("DEPRECATION")
class CastModule : Module() {
    private data class Device(val id: String, val name: String, val model: String, val host: InetAddress, val port: Int, val network: Network?)
    private var application: Context? = null
    private val context get() = application ?: requireNotNull(appContext.reactContext).applicationContext
    private val nsd get() = context.getSystemService(NsdManager::class.java)
    private val wifi get() = context.applicationContext.getSystemService(WifiManager::class.java)
    private val devices = LinkedHashMap<String, Device>()
    private val unresolved = ArrayDeque<NsdServiceInfo>()
    private val visible = mutableSetOf<String>()
    private var resolving = false
    private var discovery: NsdManager.DiscoveryListener? = null
    private var multicast: WifiManager.MulticastLock? = null
    private var wifiLock: WifiManager.WifiLock? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private var connection: CastConnection? = null
    private var relay: CastRelay? = null
    private var serial = 0
    private val executor: ExecutorService = Executors.newSingleThreadExecutor()
    private val queue = CoroutineScope(executor.asCoroutineDispatcher())

    override fun definition() = ModuleDefinition {
        Name("BlednifyCast")
        OnCreate { application = appContext.reactContext?.applicationContext }
        Events("castDevices", "castMessage", "castLost", "castDiscoveryError", "castControl")
        Function("requiresPermission") { Build.VERSION.SDK_INT >= 37 && context.applicationInfo.targetSdkVersion >= 37 }
        Function("discover") { executor.execute { discover() } }
        Function("stopDiscovery") { executor.execute { stopDiscovery() } }

        AsyncFunction("connect") { id: String ->
            val device = synchronized(devices) { devices.values.firstOrNull { it.id == id } }
                ?: error("Cast device is no longer available")
            open(device, null, null)
        }.runOnQueue(queue)
        AsyncFunction("resume") { owner: String ->
            val saved = context.getSharedPreferences("blednify-cast", Context.MODE_PRIVATE).getString("receiver", null)
                ?: return@AsyncFunction null
            val data = JSONObject(saved)
            val network = wifiNetwork() ?: return@AsyncFunction null
            val host = InetAddress.getByName(data.getString("host"))
            val device = Device(data.getString("id"), data.getString("name"), "", host, data.getInt("port"), network)
            open(device, data.getString("session"), owner)
        }.runOnQueue(queue)
        Function("forget") { executor.execute { forget() } }
        AsyncFunction("expose") { uri: String, mime: String, headers: Map<String, String> ->
            relay?.expose(uri, mime, headers) ?: error("Connect the phone to Wi-Fi to share this song")
        }.runOnQueue(queue)
        Function("revoke") { url: String -> executor.execute { relay?.revoke(url) } }
        AsyncFunction("load") { json: String, seconds: Double, playing: Boolean ->
            requireNotNull(connection).load(JSONObject(json), seconds, playing).toString()
        }.runOnQueue(queue)
        AsyncFunction("command") { command: String, value: Double? ->
            requireNotNull(connection).command(command, value).toString()
        }.runOnQueue(queue)
        AsyncFunction("queueNext") { json: String, remove: Int? ->
            requireNotNull(connection).queueNext(JSONObject(json), remove).toString()
        }.runOnQueue(queue)
        AsyncFunction("removeNext") { id: Int ->
            connection?.removeNext(id)
            Unit
        }.runOnQueue(queue)
        Function("surface") { key: String, title: String, artist: String, duration: Double, position: Double, state: String, artwork: String? ->
            CastService.publish(key, title, artist, duration.toLong(), position.toLong(), state, artwork)
        }
        AsyncFunction("disconnect") { owner: String? ->
            try {
                if (owner != null) requireNotNull(connection).stopOwned(owner)
            } finally {
                if (owner != null) forget()
                disconnect()
            }
            Unit
        }.runOnQueue(queue)
        OnDestroy {
            executor.execute {
                stopDiscovery()
                disconnect()
                executor.shutdown()
            }
        }
    }

    private fun forget() {
        context.getSharedPreferences("blednify-cast", Context.MODE_PRIVATE).edit().remove("receiver").apply()
    }

    private fun open(device: Device, existing: String?, owner: String?): Map<String, String> {
        disconnect()
        val attempt = ++serial
        val network = device.network ?: wifiNetwork()
        val client = CastConnection(device.host, device.port, { channel, data ->
            if (channel == RECEIVER) {
                data.optJSONObject("status")?.optJSONObject("volume")?.let { volume ->
                    CastService.setVolume(volume.optDouble("level", 1.0))
                }
            }
            sendEvent("castMessage", mapOf("channel" to channel, "json" to data.toString()))
        }, {
            executor.execute {
                if (serial == attempt) {
                    disconnect()
                    sendEvent("castLost")
                }
            }
        }, { network?.socketFactory?.createSocket() ?: Socket() })
        connection = client
        try {
            val session = client.launch(existing, BuildConfig.CAST_APP_ID.ifEmpty { DEFAULT_RECEIVER })
            val snapshot = if (owner != null) client.command("GET_STATUS") else null
            if (snapshot != null) {
                val status = snapshot.optJSONArray("status")?.optJSONObject(0) ?: error("Cast playback ended")
                val metadata = status.optJSONObject("media")?.optJSONObject("customData")
                if (status.optString("playerState") == "IDLE" || metadata?.optString("owner") != owner) {
                    error("Cast playback belongs to another sender")
                }
            }
            if (network != null) relay = CastRelay(client.localAddress, device.host, context.contentResolver)
            wifiLock = wifi.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "Blednify:Cast").apply { acquire() }
            wakeLock = context.getSystemService(PowerManager::class.java)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Blednify:Cast").apply { acquire() }
            CastService.attach(
                device.name,
                { command, position -> sendEvent("castControl", mapOf("command" to command, "position" to position)) },
                { level -> runCatching { executor.execute { runCatching { connection?.command("SET_VOLUME", level) } } } },
            )
            ContextCompat.startForegroundService(context, Intent(context, CastService::class.java))
            if (existing == null) {
                val endpoint = JSONObject().put("id", device.id).put("name", device.name)
                    .put("host", device.host.hostAddress).put("port", device.port).put("session", session)
                context.getSharedPreferences("blednify-cast", Context.MODE_PRIVATE)
                    .edit().putString("receiver", endpoint.toString()).apply()
            }
            return buildMap {
                put("session", session)
                put("name", device.name)
                snapshot?.let { put("status", it.toString()) }
            }
        } catch (error: Exception) {
            disconnect()
            throw error
        }
    }

    private fun wifiNetwork(): Network? {
        val cm = context.getSystemService(ConnectivityManager::class.java)
        return cm.allNetworks.firstOrNull { cm.getNetworkCapabilities(it)?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true }
    }

    private fun disconnect() {
        serial++
        connection?.close()
        connection = null
        relay?.close()
        relay = null
        wifiLock?.release()
        wifiLock = null
        wakeLock?.release()
        wakeLock = null
        CastService.detach()
        context.stopService(Intent(context, CastService::class.java))
    }

    private fun publishDevices() {
        val found = synchronized(devices) { devices.values.distinctBy { it.id }.map {
            mapOf("id" to it.id, "name" to it.name, "model" to it.model)
        } }
        sendEvent("castDevices", mapOf("devices" to found))
    }

    private fun discover() {
        if (discovery != null) return
        synchronized(devices) { devices.clear() }
        publishDevices()
        val listener = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(type: String) = Unit
            override fun onDiscoveryStopped(type: String) = Unit
            override fun onStopDiscoveryFailed(type: String, code: Int) = Unit
            override fun onStartDiscoveryFailed(type: String, code: Int) {
                executor.execute { if (discovery === this) discoveryError() }
            }
            override fun onServiceFound(info: NsdServiceInfo) {
                executor.execute {
                    if (discovery !== this) return@execute
                    if (!visible.add(info.serviceName)) return@execute
                    unresolved.add(info)
                    resolveNext()
                }
            }
            override fun onServiceLost(info: NsdServiceInfo) {
                executor.execute {
                    if (discovery !== this) return@execute
                    visible.remove(info.serviceName)
                    unresolved.removeAll { it.serviceName == info.serviceName }
                    synchronized(devices) { devices.remove(info.serviceName) }
                    publishDevices()
                }
            }
        }
        try {
            if (Build.VERSION.SDK_INT < 33 || SdkExtensions.getExtensionVersion(33) < 7) {
                multicast = wifi.createMulticastLock("Blednify:Cast discovery").apply { acquire() }
            }
            discovery = listener
            nsd.discoverServices("_googlecast._tcp.", NsdManager.PROTOCOL_DNS_SD, listener)
        } catch (_: Exception) { discoveryError() }
    }

    private fun discoveryError() {
        stopDiscovery()
        sendEvent("castDiscoveryError")
    }

    private fun resolveNext() {
        val owner = discovery ?: return
        if (resolving) return
        val info = unresolved.removeFirstOrNull() ?: return
        resolving = true
        val listener = object : NsdManager.ResolveListener {
            override fun onResolveFailed(service: NsdServiceInfo, code: Int) = result(null)
            override fun onServiceResolved(service: NsdServiceInfo) = result(service)
            private fun result(service: NsdServiceInfo?) {
                executor.execute {
                    resolving = false
                    if (owner === discovery && service != null && info.serviceName in visible) {
                        val host = if (Build.VERSION.SDK_INT >= 34) {
                            service.hostAddresses.sortedBy { it is Inet6Address }.firstOrNull()
                        } else service.host
                        fun txt(key: String) = service.attributes[key]?.toString(Charsets.UTF_8)
                        if (host != null && !host.isAnyLocalAddress && !host.isMulticastAddress && service.port in 1..65535) {
                            val device = Device(txt("id") ?: service.serviceName, txt("fn") ?: service.serviceName,
                                txt("md") ?: "", host, service.port, if (Build.VERSION.SDK_INT >= 33) service.network else null)
                            synchronized(devices) { devices[service.serviceName] = device }
                            publishDevices()
                        }
                    }
                    resolveNext()
                }
            }
        }
        try { nsd.resolveService(info, listener) } catch (_: Exception) { listener.onResolveFailed(info, 0) }
    }

    private fun stopDiscovery() {
        discovery?.let { runCatching { nsd.stopServiceDiscovery(it) } }
        discovery = null
        unresolved.clear()
        visible.clear()
        multicast?.release()
        multicast = null
    }
}
