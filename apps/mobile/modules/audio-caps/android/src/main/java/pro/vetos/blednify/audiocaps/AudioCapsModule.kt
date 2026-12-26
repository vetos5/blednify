package pro.vetos.blednify.audiocaps

import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioMixerAttributes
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

    Function("getBitPerfectUsbFormats") {
      if (Build.VERSION.SDK_INT < 34) emptyList() else runCatching {
        val manager = appContext.reactContext?.getSystemService(AudioManager::class.java)
        manager?.getDevices(AudioManager.GET_DEVICES_OUTPUTS)?.filter { device ->
          device.type == AudioDeviceInfo.TYPE_USB_DEVICE || device.type == AudioDeviceInfo.TYPE_USB_HEADSET ||
            device.type == AudioDeviceInfo.TYPE_USB_ACCESSORY
        }?.flatMap { device ->
          manager.getSupportedMixerAttributes(device).mapNotNull { mixer ->
            if (mixer.mixerBehavior != AudioMixerAttributes.MIXER_BEHAVIOR_BIT_PERFECT) return@mapNotNull null
            val format = mixer.format
            val bits = when (format.encoding) {
              AudioFormat.ENCODING_PCM_16BIT -> 16
              AudioFormat.ENCODING_PCM_24BIT_PACKED -> 24
              AudioFormat.ENCODING_PCM_32BIT -> 32
              else -> return@mapNotNull null
            }
            mapOf("rate" to format.sampleRate, "bits" to bits, "channels" to format.channelCount)
          }
        } ?: emptyList()
      }.getOrDefault(emptyList())
    }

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
