package pro.vetos.blednify.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews
import androidx.media3.common.util.UnstableApi

@UnstableApi
class PlayerWidget : SurfaceWidget()

@UnstableApi
class CoverWidget : SurfaceWidget()

@UnstableApi
abstract class SurfaceWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    PlaybackSurface.refresh(context)
  }

  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
    PlaybackSurface.refresh(context)
  }

  override fun onDeleted(context: Context, ids: IntArray) {
    PlaybackSurface.refresh(context)
  }
}

@UnstableApi
class WidgetControls : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val control = Control.entries.firstOrNull { intent.action == it.name } ?: return
    val pending = goAsync()
    PlaybackSurface.widgetClick(context, control, pending::finish)
  }
}

@UnstableApi
internal object Widgets {
  private const val TALL_HEIGHT_DP = 90
  private val providers = listOf(PlayerWidget::class.java, CoverWidget::class.java)

  fun installed(context: Context): Boolean {
    val manager = AppWidgetManager.getInstance(context)
    return providers.any { manager.getAppWidgetIds(ComponentName(context, it)).isNotEmpty() }
  }

  fun renderAll(context: Context, state: NowPlaying, directPlay: Boolean) {
    val manager = AppWidgetManager.getInstance(context)
    for (provider in providers) {
      for (id in manager.getAppWidgetIds(ComponentName(context, provider))) {
        val views = when {
          provider == CoverWidget::class.java ->
            view(context, R.layout.widget_cover, state, directPlay)
          Build.VERSION.SDK_INT >= 31 -> RemoteViews(mapOf(
            SizeF(180f, 40f) to view(context, R.layout.widget_player, state, directPlay),
            SizeF(180f, TALL_HEIGHT_DP.toFloat()) to view(context, R.layout.widget_player_tall, state, directPlay)
          ))
          else -> {
            val height = manager.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT)
            val layout = if (height >= TALL_HEIGHT_DP) R.layout.widget_player_tall else R.layout.widget_player
            view(context, layout, state, directPlay)
          }
        }
        manager.updateAppWidget(id, views)
      }
    }
  }

  private fun view(context: Context, layout: Int, state: NowPlaying, directPlay: Boolean) =
    RemoteViews(context.packageName, layout).apply {
      setOnClickPendingIntent(R.id.widget_open, activityIntent(context, resume = false))
      setImageViewBitmap(R.id.widget_artwork, state.cover)
      val playIcon = if (state.playing) R.drawable.widget_pause else R.drawable.widget_play
      val playLabel = if (state.playing) R.string.widget_pause else R.string.widget_play
      setImageViewResource(R.id.widget_play, playIcon)
      setContentDescription(R.id.widget_play, context.getString(playLabel))
      setOnClickPendingIntent(
        R.id.widget_play,
        if (directPlay) activityIntent(context, resume = true) else controlIntent(context, Control.TOGGLE)
      )

      if (layout != R.layout.widget_cover) {
        setTextViewText(R.id.widget_title, state.title.ifEmpty { context.getString(R.string.widget_app_name) })
        setTextViewText(R.id.widget_artist, state.artist.ifEmpty {
          if (state.title.isEmpty()) context.getString(R.string.widget_empty) else ""
        })
        skipButton(context, R.id.widget_previous, Control.PREVIOUS, state.hasSong)
        skipButton(context, R.id.widget_next, Control.NEXT, state.hasSong)
      }
      if (layout == R.layout.widget_player_tall) {
        setViewVisibility(R.id.widget_like, if (state.liked == null) View.INVISIBLE else View.VISIBLE)
        val heart = if (state.liked == true) R.drawable.widget_liked else R.drawable.widget_unliked
        val label = if (state.liked == true) R.string.widget_unlike else R.string.widget_like
        setImageViewResource(R.id.widget_like, heart)
        setContentDescription(R.id.widget_like, context.getString(label))
        setOnClickPendingIntent(R.id.widget_like, controlIntent(context, Control.LIKE))
      }
    }

  private fun RemoteViews.skipButton(context: Context, id: Int, action: Control, available: Boolean) {
    setInt(id, "setImageAlpha", if (available) 255 else 92)
    setOnClickPendingIntent(id, if (available) controlIntent(context, action) else null)
  }

  private fun controlIntent(context: Context, control: Control): PendingIntent =
    PendingIntent.getBroadcast(
      context, 0, Intent(context, WidgetControls::class.java).setAction(control.name), PendingIntent.FLAG_IMMUTABLE
    )
}
