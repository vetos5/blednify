package pro.vetos.blednify.widget

import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import androidx.media3.common.util.UnstableApi

@UnstableApi
class PlaybackTile : TileService() {
  override fun onStartListening() {
    super.onStartListening()
    PlaybackSurface.watch(this)
  }

  override fun onStopListening() {
    PlaybackSurface.unwatch(this)
    super.onStopListening()
  }

  override fun onDestroy() {
    PlaybackSurface.unwatch(this)
    super.onDestroy()
  }

  override fun onClick() {
    if (isLocked) unlockAndRun { PlaybackSurface.tileClick(this) }
    else PlaybackSurface.tileClick(this)
  }

  internal fun render(state: NowPlaying) {
    val tile = qsTile ?: return
    tile.label = getString(R.string.widget_app_name)
    tile.state = if (state.playing) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
    if (Build.VERSION.SDK_INT >= 29) {
      tile.subtitle = state.title.ifEmpty { getString(R.string.widget_empty) }
    }
    tile.updateTile()
  }

  @Suppress("DEPRECATION")
  internal fun openPlayer() {
    if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(activityIntent(this, resume = true))
    else startActivityAndCollapse(playerIntent(this, control = Control.TOGGLE))
  }
}
