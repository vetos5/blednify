package pro.vetos.blednify.netfiles

import com.burgstaller.okhttp.DispatchingAuthenticator
import com.burgstaller.okhttp.basic.BasicAuthenticator
import com.burgstaller.okhttp.digest.Credentials
import com.burgstaller.okhttp.digest.DigestAuthenticator
import com.hierynomus.msdtyp.AccessMask
import com.hierynomus.mssmb2.SMB2ShareAccess
import com.hierynomus.msfscc.FileAttributes
import com.hierynomus.smbj.SMBClient
import com.hierynomus.smbj.SmbConfig
import com.hierynomus.smbj.auth.AuthenticationContext
import com.hierynomus.smbj.connection.Connection
import com.hierynomus.smbj.share.DiskShare
import com.hierynomus.security.bc.BCSecurityProvider
import okhttp3.Dns
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.IOException
import java.io.InputStream
import java.net.Proxy
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.security.cert.CertificateException
import java.util.EnumSet
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLException

internal class StorageFailure(val reason: String) : IOException(reason)

internal fun failure(error: Throwable): String {
    for (cause in generateSequence(error) { it.cause?.takeUnless { parent -> parent === it } }) {
        if (cause is StorageFailure) return cause.reason
        if (cause is UnknownHostException) return "host"
        if (cause is SSLException || cause is CertificateException) return "certificate"
        if (cause is SocketTimeoutException || cause is java.util.concurrent.TimeoutException) return "timeout"
        if (cause is com.hierynomus.mssmb2.SMBApiException) {
            return when (cause.statusCode) {
                0xc000006dL, 0xc000006aL, 0xc0000064L, 0xc0000022L, 0xc0000234L -> "auth"
                0xc00000ccL, 0xc0000034L, 0xc000003aL -> "missing"
                else -> "network"
            }
        }
    }
    return "network"
}

internal data class Entry(val name: String, val directory: Boolean, val size: Long, val modified: Long) {
    fun wire() = mapOf("name" to name, "directory" to directory, "size" to size.toDouble(), "modified" to modified.toDouble())
}

internal interface RemoteFiles : AutoCloseable {
    fun list(path: String): Map<String, Any>
    fun stat(path: String): Entry
    fun open(path: String, start: Long, end: Long, size: Long): InputStream
    fun disconnected() {}
    override fun close() {}
}

internal fun segments(path: String): List<String> {
    if (path.isEmpty()) return emptyList()
    return path.split('/').also { parts ->
        require(parts.none { it.isEmpty() || it == "." || it == ".." || '\\' in it || '\u0000' in it })
    }
}

internal class DavFiles(address: String, user: String, password: String, allowHttp: Boolean) : RemoteFiles {
    private val base = address.toHttpUrl().let {
        require(it.username.isEmpty() && it.password.isEmpty() && it.query == null && it.fragment == null)
        require(it.isHttps || allowHttp)
        if (it.encodedPath.endsWith('/')) it else it.newBuilder().addPathSegment("").build()
    }
    private val credentials = Credentials(user, password)
    private val client = OkHttpClient.Builder()
        .followRedirects(false)
        .proxy(Proxy.NO_PROXY)
        .dns(object : Dns {
            override fun lookup(hostname: String): List<java.net.InetAddress> {
                val addresses = Dns.SYSTEM.lookup(hostname)
                if (base.isHttps) return addresses
                return addresses.filter { address ->
                    val bytes = address.address
                    val privateVpn = bytes.size == 4 && bytes[0].toInt() == 100 && (bytes[1].toInt() and 0xc0) == 64
                    val uniqueLocal = bytes.size == 16 && (bytes[0].toInt() and 0xfe) == 0xfc
                    address.isSiteLocalAddress || address.isLinkLocalAddress || address.isLoopbackAddress || privateVpn || uniqueLocal
                }.ifEmpty { throw StorageFailure("cleartext") }
            }
        })
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(7, TimeUnit.SECONDS)
        .authenticator(DispatchingAuthenticator.Builder()
            .with("digest", DigestAuthenticator(credentials))
            .with("basic", BasicAuthenticator(credentials))
            .build())
        .build()

    private fun request(path: String, directory: Boolean = false): Request.Builder {
        val url = base.newBuilder().apply {
            segments(path).forEach { addPathSegment(it) }
            if (directory && path.isNotEmpty()) addPathSegment("")
        }.build()
        return Request.Builder().url(url).header("Accept-Encoding", "identity")
    }

    private fun execute(request: Request): Response {
        val response = client.newCall(request).execute()
        if (response.isSuccessful) return response
        response.close()
        throw StorageFailure(when (response.code) {
            401, 403 -> "auth"
            404, 410 -> "missing"
            408, 504 -> "timeout"
            else -> "network"
        })
    }

    override fun list(path: String): Map<String, Any> {
        val request = request(path, true).header("Depth", "1")
            .method("PROPFIND", PROPS.toRequestBody("application/xml; charset=utf-8".toMediaType())).build()
        return execute(request).use { response ->
            val source = response.body?.source() ?: throw StorageFailure("network")
            if (source.request(MAX_LIST_BYTES + 1)) throw StorageFailure("large")
            mapOf("xml" to source.readUtf8(), "url" to request.url.toString())
        }
    }

    override fun stat(path: String): Entry = execute(request(path).head().build()).use {
        val size = it.header("Content-Length")?.toLongOrNull() ?: throw StorageFailure("range")
        Entry(segments(path).last(), false, size, it.headers.getDate("Last-Modified")?.time ?: 0)
    }

    override fun open(path: String, start: Long, end: Long, size: Long): InputStream {
        val response = execute(request(path).header("Range", "bytes=$start-$end").build())
        val body = response.body
        if (body == null || !(response.code == 206 && response.header("Content-Range") == "bytes $start-$end/$size" ||
                response.code == 200 && start == 0L && end == size - 1 && body.contentLength() == size)) {
            response.close()
            throw StorageFailure("range")
        }
        return body.byteStream()
    }

    override fun disconnected() = client.connectionPool.evictAll()
    override fun close() {
        client.dispatcher.cancelAll()
        disconnected()
    }

    private companion object {
        const val MAX_LIST_BYTES = 16L * 1024 * 1024
        const val PROPS = """<propfind xmlns="DAV:"><prop><resourcetype/><getcontentlength/><getlastmodified/><getetag/></prop></propfind>"""
    }
}

internal class SmbFiles(
    private val host: String, private val port: Int, private val share: String, private val user: String, private val password: String
) : RemoteFiles {
    // A share open to guests: such a session has no key to sign with, and SMBJ refuses it while signing is required.
    private val guest = user.isEmpty() && password.isEmpty()
    private val client = SMBClient(SmbConfig.builder()
        .withSecurityProvider(BCSecurityProvider())
        .withSigningRequired(!guest)
        // Bounds every request. No socket read timeout: it would tear down a connection that is only idle,
        // as it is whenever the player has buffered enough.
        .withTimeout(6, TimeUnit.SECONDS)
        .build())
    private var connection: Connection? = null
    private var disk: DiskShare? = null
    private var closed = false

    @Synchronized
    private fun disk(): DiskShare {
        check(!closed)
        disk?.let { if (connection?.isConnected == true && it.isConnected) return it }
        disconnected()
        val conn = client.connect(host, port)
        connection = conn
        try {
            val domain = user.substringBefore('\\', "")
            val login = user.substringAfter('\\')
            val session = conn.authenticate(
                if (guest) AuthenticationContext.guest() else AuthenticationContext(login, password.toCharArray(), domain))
            val shareConnection = session.connectShare(share)
            return (shareConnection as? DiskShare ?: throw StorageFailure("missing")).also { disk = it }
        } catch (error: Exception) {
            disconnected()
            throw error
        }
    }

    private fun <T> access(operation: (DiskShare) -> T): T {
        val kept = synchronized(this) { disk }
        val share = disk()
        try {
            return operation(share)
        } catch (error: Exception) {
            // A refused file leaves the connection sound, and other reads are using it.
            if (failure(error).let { it == "missing" || it == "auth" }) throw error
            drop(share)
            // A kept connection may have died unnoticed (server restarted, network changed).
            if (share !== kept) throw error
            return access(operation)
        }
    }

    @Synchronized
    private fun drop(share: DiskShare) {
        if (disk === share) disconnected()
    }

    override fun list(path: String): Map<String, Any> = access { share ->
        val entries = share.list(segments(path).joinToString("\\")).asSequence()
            .filter { it.fileName != "." && it.fileName != ".." && it.fileAttributes and FileAttributes.FILE_ATTRIBUTE_REPARSE_POINT.value == 0L }
            .map {
                Entry(it.fileName, it.fileAttributes and FileAttributes.FILE_ATTRIBUTE_DIRECTORY.value != 0L,
                    it.endOfFile, it.lastWriteTime.toEpochMillis()).wire()
            }.toList()
        mapOf("entries" to entries)
    }

    override fun stat(path: String): Entry = access { share ->
        val info = share.getFileInformation(segments(path).joinToString("\\"))
        Entry(segments(path).last(), info.standardInformation.isDirectory,
            info.standardInformation.endOfFile, info.basicInformation.lastWriteTime.toEpochMillis())
    }

    override fun open(path: String, start: Long, end: Long, size: Long): InputStream = access { share ->
        val file = share.openFile(segments(path).joinToString("\\"), EnumSet.of(AccessMask.GENERIC_READ), null,
            SMB2ShareAccess.ALL, com.hierynomus.mssmb2.SMB2CreateDisposition.FILE_OPEN, null)
        object : InputStream() {
            private var position = start
            override fun read(): Int {
                val one = ByteArray(1)
                return if (read(one, 0, 1) == 1) one[0].toInt() and 255 else -1
            }
            override fun read(bytes: ByteArray, offset: Int, length: Int): Int {
                if (position > end) return -1
                return try {
                    val count = file.read(bytes, position, offset, minOf(length.toLong(), end - position + 1).toInt())
                    if (count > 0) position += count
                    count
                } catch (error: Exception) {
                    drop(share)
                    throw error
                }
            }
            override fun close() {
                runCatching { file.close() }
            }
        }
    }

    @Synchronized
    override fun disconnected() {
        val conn = connection
        connection = null
        disk = null
        runCatching { conn?.close(true) }
    }

    @Synchronized
    override fun close() {
        closed = true
        disconnected()
        client.close()
    }
}
