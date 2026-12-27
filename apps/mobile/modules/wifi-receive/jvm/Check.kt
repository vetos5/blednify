package pro.vetos.blednify.receive

import java.io.File
import java.net.InetAddress
import java.net.Socket
import java.nio.file.Files
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

// Plain JVM, no Android or Gradle. Pass the page path to keep the loopback fixture up for browser QA.
fun main(args: Array<String>) {
    val root = Files.createTempDirectory("receive-test").toFile()
    Runtime.getRuntime().addShutdownHook(Thread { root.deleteRecursively() })
    val local = InetAddress.getByName("127.0.0.1")
    if (args.isNotEmpty()) {
        val fixture = Receiver(local, root, File(args.single()).readBytes(), { true }, { AutoCloseable {} },
            { dir -> println(dir.walk().filter { it.isFile }.map { it.relativeTo(dir).path }.toList()) },
            { println(it) })
        println(fixture.url + "#" + fixture.code)
        readLine()
        fixture.stop()
        return
    }

    check(uploadPath("A%20B/%E5%A4%9C%2B.flac") == "A B/夜+.flac")
    for (bad in listOf("/a", "../a", "%2e%2E%2fa", "a//b", "C:%5Ca", "a%00b", "%ff", "aux.mp3",
        "LPT1.mp3", "dir./a", "a%0db", "a\\b", "a/.", "con .a", "a/..", "é".repeat(128))) {
        check(runCatching { uploadPath(bad) }.isFailure) { bad }
    }
    for (ext in listOf("MP3", "flac", "LRC", "txt", "jpg", "cue", "m3u8", "pls", "xspf")) {
        check(sizeLimit("a.$ext") > 0)
    }
    check(sizeLimit("a.mp3.exe") == 0L)
    val pairing = Pairing()
    check(!pairing.authorized(""))
    val first = pairing.pair(pairing.code)!!
    check(pairing.authorized(first))
    check(pairing.pair(pairing.code) != first && !pairing.authorized(first))
    repeat(5) { check(pairing.pair("wrong") == null) }
    check(pairing.locked && pairing.pair(pairing.code) == null)

    var now = 0L
    var reason = ""
    val batches = mutableListOf<File>()
    val server = Receiver(local, root, byteArrayOf(), { true }, { AutoCloseable {} },
        { batches.add(it) }, { reason = it }, { now })
    val host = server.url.removePrefix("http://").removeSuffix("/")
    fun socket() = Socket(local, host.substringAfter(':').toInt()).apply { soTimeout = 3000 }
    fun send(raw: String) = socket().use { client ->
        client.getOutputStream().write(raw.toByteArray())
        client.shutdownOutput()
        client.getInputStream().bufferedReader().readText()
    }
    val pair = "POST /pair HTTP/1.1\r\nHost: $host\r\n"
    val origin = "Origin: http://$host\r\n"
    for (bad in listOf("", "Origin: https://other\r\n", origin + origin, origin + "Host: bad\r\n",
        origin + "Transfer-Encoding: chunked\r\n", origin + "X: " + "a".repeat(4097) + "\r\n")) {
        check(send(pair + bad + "\r\n").startsWith("HTTP/1.1 400"))
    }
    check(send(pair.replace(host, "other") + origin + "\r\n").startsWith("HTTP/1.1 400"))
    val token = send(pair + origin + "X-Code: ${server.code}\r\n\r\n").substringAfter("\r\n\r\n")
    check(token.length == 64)
    val post = "POST /file HTTP/1.1\r\nHost: $host\r\n${origin}X-Session: $token\r\n"
    val file = post + "X-Path: Album/song.mp3\r\nContent-Length: 4\r\n\r\n"
    check(send(file.replace(token, "bad")).startsWith("HTTP/1.1 401"))
    check(send(file.replace("Length: 4", "Length: 3000000000")).startsWith("HTTP/1.1 413"))
    check(send(file + "12").startsWith("HTTP/1.1 400"))
    check(root.listFiles()!!.isEmpty())
    check(send(file + "1234").startsWith("HTTP/1.1 201"))
    check(send(post.replace("/file", "/finish") + "\r\n").startsWith("HTTP/1.1 204"))
    check(batches.single().resolve("Album/song.mp3").readText() == "1234")
    now = 600000
    server.checkNetwork()
    check(reason == "idle" && runCatching { socket() }.isFailure)
    val writing = CountDownLatch(1)
    val sealed = CountDownLatch(1)
    val drain = Receiver(local, root, byteArrayOf(), { true },
        { writing.countDown(); AutoCloseable {} },
        { batches.add(it); sealed.countDown() }, {})
    val next = drain.url.removePrefix("http://").removeSuffix("/")
    fun connect() = Socket(local, next.substringAfter(':').toInt()).apply { soTimeout = 3000 }
    val session = connect().use { client ->
        val login = (pair + origin + "X-Code: ${drain.code}\r\n\r\n").replace(host, next)
        client.getOutputStream().write(login.toByteArray())
        client.getInputStream().bufferedReader().readText().substringAfter("\r\n\r\n")
    }
    connect().use { client ->
        val start = file.replace(host, next).replace(token, session) + "12"
        client.getOutputStream().write(start.toByteArray())
        check(writing.await(3, TimeUnit.SECONDS))
        drain.stop()
        check(runCatching { connect() }.isFailure)
        client.getOutputStream().write("34".toByteArray())
        check(client.getInputStream().bufferedReader().readText().startsWith("HTTP/1.1 201"))
        check(sealed.await(3, TimeUnit.SECONDS))
        check(batches.size == 2 && batches.last().resolve("Album/song.mp3").readText() == "1234")
    }
    println("Receiver checks passed")
}
