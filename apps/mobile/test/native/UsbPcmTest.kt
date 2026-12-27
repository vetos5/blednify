package expo.modules.audio.sound

import java.io.File
import java.nio.ByteBuffer

fun main(args: Array<String>) {
  val folder = File(args.single())
  val formats = listOf(16 to 44_100, 24 to 96_000, 32 to 96_000)
  for ((depth, rate) in formats) {
    val expected = File(folder, "$depth.raw").readBytes()
    val source = UsbPcm(rate, depth, 12)
    check(source.matches(source.copy()))
    check(!source.matches(source.copy(rate = 48_000)))
    check(!source.matches(source.copy(channelMask = 4)))
    check(!source.matches(source.copy(bits = 8)))
    val wavPcm = File(folder, "$depth.wav.raw").readBytes()
    check(wavPcm.contentEquals(expected))
    assertWrites(wavPcm, expected)

    val encodings = if (depth == 32) listOf("fixed", "lpc") else listOf("fixed", "lpc", "verbatim")
    for (encoding in encodings) {
      val file = File(folder, "$depth-$encoding.flac").readBytes()
      val streamDepth = (((file[20].toInt() and 1) shl 4) or ((file[21].toInt() and 0xff) shr 4)) + 1
      check(depth == streamDepth)
      var offset = firstFrame(file)
      val decoded = File(folder, "$depth-$encoding.packets").readLines().flatMap { packet ->
        val size = packet.toInt()
        IntegerFlac.decode(file.copyOfRange(offset, offset + size), size, depth, 2).also { offset += size }.asIterable()
      }.toByteArray()
      check(offset == file.size)
      check(decoded.contentEquals(expected)) { "FLAC mismatch at $depth bits ($encoding)" }
      assertWrites(decoded, expected)
    }
    println("$depth-bit / $rate Hz WAV and FLAC: every byte matched across partial output writes")
  }
}

private fun assertWrites(samples: ByteArray, expected: ByteArray) {
  val input = ByteBuffer.allocateDirect(samples.size)
  input.put(samples).flip()
  val written = ByteArray(samples.size)
  while (!writePcm(input) { buffer ->
    check(buffer === input)
    val position = buffer.position()
    buffer.get(written, position, minOf(187, buffer.remaining()))
    !buffer.hasRemaining()
  }) {
    check(input.hasRemaining())
  }
  check(written.contentEquals(expected))
}


private fun firstFrame(file: ByteArray): Int {
  check(file.copyOfRange(0, 4).decodeToString() == "fLaC")
  var offset = 4
  do {
    val last = file[offset].toInt() < 0
    val length = (1..3).fold(0) { value, i -> (value shl 8) or (file[offset + i].toInt() and 255) }
    offset += 4 + length
  } while (!last)
  return offset
}
