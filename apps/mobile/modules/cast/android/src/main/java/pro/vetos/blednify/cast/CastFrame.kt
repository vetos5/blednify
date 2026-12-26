package pro.vetos.blednify.cast

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.IOException

internal data class CastFrame(val source: String, val destination: String, val namespace: String, val payload: String) {
    fun write(output: DataOutputStream) {
        val bytes = ByteArrayOutputStream()
        fun string(field: Int, value: String) {
            val data = value.toByteArray(Charsets.UTF_8)
            bytes.write(field * 8 + 2)
            bytes.varint(data.size)
            bytes.write(data)
        }
        bytes.write(byteArrayOf(8, 0)) // CASTV2_1_0
        string(2, source)
        string(3, destination)
        string(4, namespace)
        bytes.write(byteArrayOf(40, 0)) // STRING
        string(6, payload)
        val body = bytes.toByteArray()
        require(body.size <= MAX_FRAME)
        output.writeInt(body.size)
        output.write(body)
        output.flush()
    }

    companion object {
        private const val MAX_FRAME = 256 * 1024

        fun read(input: DataInputStream): CastFrame? {
            val size = input.readInt()
            if (size !in 1..MAX_FRAME) throw IOException("Invalid Cast frame size")
            val bytes = ByteArrayInputStream(ByteArray(size).also(input::readFully))
            val strings = mutableMapOf<Int, String>()
            var payloadType = -1
            while (bytes.available() > 0) {
                val tag = bytes.varint()
                val field = tag ushr 3
                when (tag and 7) {
                    0 -> {
                        val value = bytes.varint()
                        if (field == 5) payloadType = value
                    }
                    2 -> {
                        val length = bytes.varint()
                        if (length !in 0..bytes.available()) throw IOException("Invalid Cast field size")
                        val data = ByteArray(length)
                        if (length > 0) bytes.read(data)
                        if (field in 2..4 || field == 6) strings[field] = data.toString(Charsets.UTF_8)
                    }
                    else -> throw IOException("Unsupported Cast wire type")
                }
            }
            if (payloadType != 0) return null
            return CastFrame(
                strings[2] ?: throw IOException("Missing Cast source"),
                strings[3] ?: throw IOException("Missing Cast destination"),
                strings[4] ?: throw IOException("Missing Cast namespace"),
                strings[6] ?: throw IOException("Missing Cast payload"),
            )
        }
    }
}

private fun ByteArrayOutputStream.varint(value: Int) {
    var remaining = value
    while (remaining > 127) {
        write((remaining and 127) or 128)
        remaining = remaining ushr 7
    }
    write(remaining)
}

private fun ByteArrayInputStream.varint(): Int {
    var value = 0
    for (shift in 0..28 step 7) {
        val byte = read()
        if (byte < 0 || (shift == 28 && byte > 7)) throw IOException("Invalid Cast varint")
        value = value or ((byte and 127) shl shift)
        if (byte < 128) return value
    }
    throw IOException("Invalid Cast varint")
}
