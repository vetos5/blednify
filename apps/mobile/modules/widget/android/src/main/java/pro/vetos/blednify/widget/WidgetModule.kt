package pro.vetos.blednify.widget

import androidx.core.content.ContextCompat
import androidx.media3.common.util.UnstableApi
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

@UnstableApi
class WidgetModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("BlednifyWidget")

    AsyncFunction("start") {
      appContext.reactContext?.applicationContext?.let { context ->
        ContextCompat.getMainExecutor(context).execute { PlaybackSurface.refresh(context) }
      }
    }

    AsyncFunction("setHidden") { hidden: Boolean ->
      appContext.reactContext?.applicationContext?.let { context ->
        ContextCompat.getMainExecutor(context).execute {
          if (hidden) PlaybackSurface.clear(context) else PlaybackSurface.show(context)
        }
      }
    }
  }
}
