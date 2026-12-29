package pro.vetos.blednify.cast

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.InetAddress
import java.net.URI
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.json.JSONObject

private fun media(name: String, duration: Double) = JSONObject()
    .put("contentId", "http://127.0.0.1:18010/fixture/$name")
    .put("contentType", "audio/mpeg").put("streamType", "BUFFERED").put("duration", duration)
    .put("customData", JSONObject().put("owner", "ours"))

private fun post(path: String) {
    val connection = URI("http://127.0.0.1:18010/$path").toURL().openConnection() as java.net.HttpURLConnection
    connection.requestMethod = "POST"
    check(connection.responseCode == 204)
    connection.disconnect()
}

private fun JSONObject.status() = getJSONArray("status").getJSONObject(0)

fun main() {
    // Vectors from the CONNECT and PING examples in node-castv2's README, encoded with its protobuf schema.
    val examples = listOf(
        Triple(CONNECTION, "CONNECT", "000000580800120873656e6465722d301a0a72656365697665722d30222875726e3a782d636173743a636f6d2e676f6f676c652e636173742e74702e636f6e6e656374696f6e280032127b2274797065223a22434f4e4e454354227d"),
        Triple(HEARTBEAT, "PING", "000000540800120873656e6465722d301a0a72656365697665722d30222775726e3a782d636173743a636f6d2e676f6f676c652e636173742e74702e6865617274626561742800320f7b2274797065223a2250494e47227d"),
    )
    for ((channel, type, expected) in examples) {
        val message = CastFrame("sender-0", "receiver-0", channel, """{"type":"$type"}""")
        val bytes = ByteArrayOutputStream()
        message.write(DataOutputStream(bytes))
        val actual = bytes.toByteArray().joinToString("") { "%02x".format(it) }
        check(actual == expected) { "Wire fixture mismatch for $type: $actual" }
        check(CastFrame.read(DataInputStream(ByteArrayInputStream(bytes.toByteArray()))) == message)
    }
    check(runCatching { CastFrame.read(DataInputStream(ByteArrayInputStream(byteArrayOf(0, 64, 0, 0)))) }.isFailure)

    val address = InetAddress.getByName("127.0.0.1")
    val customApp = "ABCD0123"
    val ended = CountDownLatch(1)
    CastConnection(address, 18009, { _, _ -> }, { ended.countDown() }).use { cast ->
        check(cast.launch(appId = customApp) == "fake-session")
        check(cast.load(media("one", 2.0), 0.2, false).status().getString("playerState") == "PAUSED")
        check(cast.queueNext(media("two", 20.0), null).status().getJSONArray("items").length() == 2)
        check(cast.command("SEEK", 1.5).status().getDouble("currentTime") >= 1.5)
        check(cast.command("PLAY").status().getString("playerState") == "PLAYING")
        Thread.sleep(650)
        check(cast.command("GET_STATUS").status().getJSONObject("media").getString("contentId").endsWith("/two"))
        check(cast.command("PAUSE").status().getString("playerState") == "PAUSED")
        Thread.sleep(5_100) // let the native heartbeat run while media commands are idle
        check(cast.command("SET_VOLUME", 0.42).getJSONObject("status").getJSONObject("volume").getDouble("level") == 0.42)
        post("stall")
        check(cast.command("GET_STATUS").status().getString("playerState") == "BUFFERING")
        post("unstall")
        post("takeover")
        check(cast.command("GET_STATUS").status().getJSONObject("media").getString("contentId") == "other-sender")
        check(runCatching { cast.stopOwned("ours") }.isFailure)
        post("drop")
        check(runCatching { cast.command("GET_STATUS") }.isFailure)
        check(ended.await(2, TimeUnit.SECONDS))
    }
    val endedAgain = CountDownLatch(1)
    CastConnection(address, 18009, { _, _ -> }, { endedAgain.countDown() }).use { cast ->
        check(cast.launch("fake-session", customApp) == "fake-session")
        check(cast.load(media("three", 20.0), 0.5, false).status().getString("playerState") == "PAUSED")
        cast.stopOwned("ours")
        check(cast.command("GET_STATUS").status().getString("idleReason") == "CANCELLED")
        post("close")
        runCatching { cast.command("GET_STATUS") }
        check(endedAgain.await(2, TimeUnit.SECONDS))
    }
    // Stopping while the receiver is still loading must not leave it to play the song later.
    CastConnection(address, 18009, { _, _ -> }, {}).use { cast ->
        cast.launch()
        post("slow")
        check(cast.load(media("four", 20.0), 0.0, true).status().getString("playerState") == "IDLE")
        cast.stopOwned("ours")
        check(cast.command("GET_STATUS").getJSONArray("status").length() == 0)
    }
    val stats = URI("http://127.0.0.1:18010/stats").toURL().readText()
    check(JSONObject(stats).getInt("downloads") == 4)
    check(JSONObject(stats).getInt("pings") >= 1)
    println("CastV2 framing and fake receiver integration passed (four full media fetches with ranges)")
}
