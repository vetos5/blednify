package pro.vetos.blednify.netfiles

import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

class RealStorageTest {
    @Test fun byteRanges() {
        assertEquals(0L..99L, byteRange(null, 100))
        assertEquals(95L..99L, byteRange("bytes=-5", 100))
        assertEquals(10L..99L, byteRange("bytes=10-1000", 100))
        assertEquals(90L..99L, byteRange("bytes=90-", 100))
        assertNull(byteRange("bytes=1-2,3-4", 100))
        assertNull(byteRange("bytes=100-", 100))
        assertNull(byteRange("bytes=8-2", 100))
    }

    @Test fun resumesInterruptedResponseAtLastByte() {
        val bytes = ByteArray(2003) { (it % 251).toByte() }
        val starts = mutableListOf<Long>()
        val remote = object : RemoteFiles {
            override fun list(path: String): Map<String, Any> = emptyMap()
            override fun stat(path: String) = Entry(path, false, bytes.size.toLong(), 0)
            override fun open(path: String, start: Long, end: Long, size: Long): java.io.InputStream {
                val stop = if (starts.isEmpty()) 512 else end.toInt() + 1
                starts.add(start)
                return java.io.ByteArrayInputStream(bytes, start.toInt(), stop - start.toInt())
            }
        }
        Loopback().use { proxy ->
            val url = proxy.url("resumable", MediaFile(remote, "test", bytes.size.toLong(), 0, "audio/mpeg") {})
            assertArrayEquals(bytes, URL(url).openStream().use { it.readBytes() })
            assertEquals(listOf(0L, 512L), starts)
        }
    }

    @Test fun realSharesAndRestart() {
        val settings = File("/tmp/netfiles-fixture")
        assumeTrue(settings.isFile)
        val (host, password) = settings.readLines()
        DavFiles("http://$host:24881/dav/", "nettest", password, true).use { apache ->
            assertTrue(apache.list("imports").getValue("xml").toString().contains("Moscow"))
            val file = "imports/DJ SMASH - Moscow Never Sleeps.m4a"
            val length = apache.stat(file).size
            assertEquals(32, apache.open(file, 128, 159, length).use { it.readBytes() }.size)
        }
        val path = "imports/DJ SMASH - Moscow Never Sleeps.m4a"
        fun smb(secret: String) = SmbFiles(host, 24445, "Music", "nettest", secret)
        fun dav(secret: String) = DavFiles("http://$host:24880/", "nettest", secret, true)
        smb("wrong").use { assertEquals("auth", failure(assertThrows(Exception::class.java) { it.list("") })) }
        dav("wrong").use { assertEquals("auth", failure(assertThrows(Exception::class.java) { it.list("") })) }

        smb(password).use { smb ->
            dav(password).use { dav ->
                assertTrue(smb.list("imports").getValue("entries").toString().contains("Moscow Never Sleeps"))
                assertTrue(dav.list("imports").getValue("xml").toString().contains("Moscow"))
                val size = smb.stat(path).size
                assertEquals(size, dav.stat(path).size)
                val expected = smb.open(path, 1567, 4095, size).use { it.readBytes() }
                assertEquals(2529, expected.size)
                assertArrayEquals(expected, dav.open(path, 1567, 4095, size).use { it.readBytes() })
                Loopback().use { proxy ->
                    val url = proxy.url("test", MediaFile(smb, path, size, 1, "audio/mp4") {})
                    val head = URL(url).openConnection() as HttpURLConnection
                    head.requestMethod = "HEAD"
                    assertEquals(200, head.responseCode)
                    assertEquals(size, head.contentLengthLong)
                    assertTrue(head.getHeaderField("ETag").isNotEmpty())
                    head.disconnect()
                    val refused = URL(url.substringBeforeLast('/').substringBeforeLast('/') + "/bad/test")
                        .openConnection() as HttpURLConnection
                    assertEquals(404, refused.responseCode)
                    refused.disconnect()
                    fun checkRange() {
                        val range = URL(url).openConnection() as HttpURLConnection
                        range.setRequestProperty("Range", "bytes=1567-4095")
                        try {
                            assertEquals(206, range.responseCode)
                            assertEquals("bytes 1567-4095/$size", range.getHeaderField("Content-Range"))
                            assertArrayEquals(expected, range.inputStream.use { it.readBytes() })
                        } finally { range.disconnect() }
                    }
                    checkRange()
                    val signal = File("build/netfiles-restart")
                    signal.writeText("ready")
                    val deadline = System.nanoTime() + 90_000_000_000L
                    while (signal.readText() != "restarted" && System.nanoTime() < deadline) Thread.sleep(200)
                    assertEquals("restarted", signal.readText())
                    checkRange()
                    assertArrayEquals(expected, dav.open(path, 1567, 4095, size).use { it.readBytes() })
                }
            }
        }
    }
}
