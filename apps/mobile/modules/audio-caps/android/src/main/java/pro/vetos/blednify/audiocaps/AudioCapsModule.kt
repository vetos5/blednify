package pro.vetos.blednify.audiocaps

import android.media.AudioManager
import android.media.MediaCodecList
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.Locale

class AudioCapsModule : Module() {
  private val decoderTypes by lazy {
    MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos
      .filterNot { it.isEncoder }
      .flatMap { it.supportedTypes.map { mime -> mime.lowercase(Locale.ROOT) } }
      .toSet()
  }

  override fun definition() = ModuleDefinition {
    Name("AudioCaps")

    Function("getCapabilities") {
      val spatializer = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S_V2) {
        appContext.reactContext?.getSystemService(AudioManager::class.java)?.spatializer
      } else null
      mapOf(
        "ac3" to ("audio/ac3" in decoderTypes),
        "eac3" to ("audio/eac3" in decoderTypes),
        "eac3Joc" to ("audio/eac3-joc" in decoderTypes),
        "ac4" to ("audio/ac4" in decoderTypes),
        "truehd" to ("audio/true-hd" in decoderTypes),
        "spatializer" to mapOf(
          "available" to (spatializer?.isAvailable == true),
          "enabled" to (spatializer?.isEnabled == true)
        )
      )
    }
  }
}
