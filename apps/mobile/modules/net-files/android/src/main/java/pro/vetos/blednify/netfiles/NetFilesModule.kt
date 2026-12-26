package pro.vetos.blednify.netfiles

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

class NetFilesModule : Module() {
    private val sources = ConcurrentHashMap<String, RemoteFiles>()
    private val cleanup = Executors.newSingleThreadExecutor()
    private val proxy = lazy { Loopback() }

    private fun release(id: String) {
        val previous = sources.remove(id) ?: return
        if (proxy.isInitialized()) proxy.value.forget(previous)
        cleanup.execute { runCatching { previous.close() } }
    }

    override fun definition() = ModuleDefinition {
        Name("NetFiles")
        Events("reachability")

        Function("configure") { id: String, protocol: String, address: String, port: Int, share: String,
            user: String, password: String, allowHttp: Boolean ->
            val remote = if (protocol == "smb") SmbFiles(address, port, share, user, password)
                else DavFiles(address, user, password, allowHttp)
            release(id)
            sources[id] = remote
        }

        Function("remove") { id: String -> release(id) }
        Function("forget") { id: String -> if (proxy.isInitialized()) proxy.value.forget(id) }

        AsyncFunction("list") { id: String, path: String ->
            result { source(id).list(path) }
        }

        AsyncFunction("stat") { id: String, path: String ->
            result { source(id).stat(path).wire() }
        }

        Function("url") { id: String, fileId: String, path: String, size: Double, modified: Double, mime: String ->
            val remote = sources[id]
            if (remote == null) "" else proxy.value.url(fileId, MediaFile(
                remote, path, size.toLong(), modified.toLong(),
                mime.takeIf { it.matches(Regex("[a-zA-Z0-9.+-]+/[a-zA-Z0-9.+-]+")) } ?: "application/octet-stream"
            ) { online ->
                if (sources[id] === remote) sendEvent("reachability", mapOf("id" to id, "online" to online))
            })
        }

        OnDestroy {
            sources.keys.toList().forEach(::release)
            if (proxy.isInitialized()) proxy.value.close()
            cleanup.shutdown()
        }
    }

    private fun source(id: String) = sources[id] ?: throw StorageFailure("missing")

    private fun result(block: () -> Map<String, Any>): Map<String, Any> = try {
        block()
    } catch (error: Exception) {
        mapOf("error" to failure(error))
    }
}
