package pro.vetos.blednify.widget

import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.CommandButton
import androidx.media3.session.MediaController
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

internal enum class Control(val route: String) {
  TOGGLE("continue"),
  PREVIOUS("previous"),
  NEXT("next"),
  LIKE("like")
}

internal data class NowPlaying(
  val title: String = "",
  val artist: String = "",
  val playing: Boolean = false,
  val hasSong: Boolean = false,
  val liked: Boolean? = null,
  val cover: Bitmap? = null
)

@UnstableApi
internal object PlaybackSurface {
  private const val SERVICE = "expo.modules.audio.service.AudioControlsService"
  private const val LIKE_ACTION = "expo.modules.audio.action.TOGGLE_LIKE"
  private const val TAP_TIMEOUT_MS = 4_000L
  private val handler = Handler(Looper.getMainLooper())
  private val scope = CoroutineScope(Dispatchers.Main)
  private var connection: ListenableFuture<MediaController>? = null
  private val tiles = mutableSetOf<PlaybackTile>()
  private var pendingTaps = 0
  private var hidden = false
  private var artKey: String? = null
  private var artJob: Job? = null
  private var generation = 0
  private var state = NowPlaying()

  private fun service(context: Context) = ComponentName(context.packageName, SERVICE)
  private fun controller(): MediaController? =
    connection?.takeIf { it.isDone }?.let { runCatching { it.get() }.getOrNull() }?.takeIf { it.isConnected }

  fun refresh(receiver: Context) {
    // A widget's onUpdate hands over a restricted context that may not bind to the session's service.
    val context = receiver.applicationContext
    if (inUse(context)) {
      connect(context)
      controller()?.let { read(context, it) }
      Widgets.renderAll(context, state, hidden)
    } else {
      releaseIfUnused(context)
    }
  }

  fun clear(context: Context) {
    hidden = true
    forgetArt()
    state = NowPlaying()
    Widgets.renderAll(context, state, directPlay = true)
    tiles.forEach { it.render(state) }
  }

  fun show(context: Context) {
    hidden = false
    controller()?.let { read(context, it) }
  }

  fun watch(tile: PlaybackTile) {
    tiles.add(tile)
    tile.render(state)
    connect(tile.applicationContext)
  }

  fun unwatch(tile: PlaybackTile) {
    tiles.remove(tile)
    releaseIfUnused(tile.applicationContext)
  }

  private fun inUse(context: Context): Boolean =
    tiles.isNotEmpty() || pendingTaps > 0 || Widgets.installed(context)

  private fun releaseIfUnused(context: Context) {
    if (inUse(context)) return
    val future = connection
    connection = null
    future?.let(MediaController::releaseFuture)
    forgetArt()
    state = NowPlaying()
  }

  private fun connect(context: Context): ListenableFuture<MediaController> {
    connection?.let { return it }
    val future = MediaController.Builder(context, SessionToken(context, service(context)))
      .setListener(object : MediaController.Listener {
        override fun onDisconnected(controller: MediaController) {
          if (connection?.takeIf { it.isDone }?.let { runCatching { it.get() }.getOrNull() } !== controller) return
          connection = null
          forgetArt()
          publish(context, NowPlaying())
        }

        override fun onMediaButtonPreferencesChanged(controller: MediaController, mediaButtonPreferences: List<CommandButton>) {
          read(context, controller)
        }
      })
      .buildAsync()
    connection = future
    future.addListener({
      if (connection === future) {
        val player = controller()
        if (player == null) {
          connection = null
          MediaController.releaseFuture(future)
        } else {
          player.addListener(object : Player.Listener {
            override fun onEvents(player: Player, events: Player.Events) {
              if (events.containsAny(
                  Player.EVENT_MEDIA_METADATA_CHANGED,
                  Player.EVENT_MEDIA_ITEM_TRANSITION,
                  Player.EVENT_PLAY_WHEN_READY_CHANGED
                )) read(context, player as MediaController)
            }
          })
          read(context, player)
        }
      }
    }, ContextCompat.getMainExecutor(context))
    return future
  }

  private fun read(context: Context, player: MediaController) {
    if (hidden) return
    val metadata = player.mediaMetadata
    val title = metadata.title?.toString()?.take(160).orEmpty()
    val artist = metadata.artist?.toString()?.take(160).orEmpty()
    val like = player.mediaButtonPreferences.firstOrNull { it.isEnabled && it.sessionCommand?.customAction == LIKE_ACTION }
    val uri = metadata.artworkUri?.takeIf { title.isNotEmpty() && Widgets.installed(context) }
    val key = uri?.let(::coverKey)
    val newArt = key != artKey
    if (newArt) {
      forgetArt()
      artKey = key
    }
    publish(context, NowPlaying(
      title = title,
      artist = artist,
      playing = player.playWhenReady,
      hasSong = player.currentMediaItem != null,
      liked = like?.let { it.icon == CommandButton.ICON_HEART_FILLED },
      cover = state.cover.takeUnless { newArt }
    ))
    if (uri != null && newArt) {
      loadCover(context, uri)
    }
  }

  private fun loadCover(context: Context, uri: Uri) {
    val request = generation
    artJob = scope.launch {
      val bitmap = withContext(Dispatchers.IO) { readCover(context, uri) }
      if (request == generation && !hidden && bitmap != null) {
        publish(context, state.copy(cover = bitmap))
      }
    }
  }

  private fun forgetArt() {
    generation++
    artKey = null
    artJob?.cancel()
    artJob = null
  }

  private fun publish(context: Context, next: NowPlaying) {
    if (state == next) return
    val tileChanged = state.title != next.title || state.playing != next.playing
    state = next
    Widgets.renderAll(context, next, hidden)
    if (tileChanged) tiles.forEach { it.render(next) }
  }

  fun tileClick(tile: PlaybackTile) {
    val context = tile.applicationContext
    val player = controller()
    if (player == null || hidden || player.currentMediaItem == null) {
      tile.openPlayer()
    } else if (!dispatch(context, player, Control.TOGGLE)) {
      tile.openPlayer()
    }
  }

  fun widgetClick(context: Context, action: Control, done: () -> Unit) {
    val app = context.applicationContext
    if (hidden) {
      if (action == Control.TOGGLE) openFromWidget(app, action)
      done()
      return
    }
    pendingTaps++
    val future = connect(app)
    var finished = false
    fun finish(player: MediaController?) {
      if (finished) return
      finished = true
      if (player == null || !dispatch(app, player, action)) openFromWidget(app, action)
      pendingTaps--
      releaseIfUnused(app)
      done()
    }
    val timeout = Runnable { finish(null) }
    handler.postDelayed(timeout, TAP_TIMEOUT_MS)
    future.addListener({
      handler.removeCallbacks(timeout)
      finish(controller())
    }, ContextCompat.getMainExecutor(app))
  }

  private fun dispatch(context: Context, player: MediaController, action: Control): Boolean {
    if (action != Control.TOGGLE && player.currentMediaItem == null) return false
    when (action) {
      Control.TOGGLE -> {
        if (!player.isCommandAvailable(Player.COMMAND_PLAY_PAUSE)) return false
        if (player.playWhenReady) {
          player.pause()
        } else {
          // An explicit widget/tile tap grants the FGS start exemption. Use expo-audio's existing
          // notification and allow the idle session player to hand Play to Android Auto's JS resume.
          // Android 12's Media3 play() preflight requires a populated notification, which idle lacks.
          val start = Intent().setComponent(service(context))
          try {
            ContextCompat.startForegroundService(context, start)
          } catch (_: IllegalStateException) {
            return false
          } catch (_: SecurityException) {
            return false
          }
          player.playWhenReady = true
        }
      }
      Control.PREVIOUS -> if (player.isCommandAvailable(Player.COMMAND_SEEK_TO_PREVIOUS)) player.seekToPrevious()
      Control.NEXT -> if (player.isCommandAvailable(Player.COMMAND_SEEK_TO_NEXT)) player.seekToNext()
      Control.LIKE -> if (state.liked != null) player.sendCustomCommand(SessionCommand(LIKE_ACTION, Bundle.EMPTY), Bundle.EMPTY)
    }
    return true
  }

  private fun openFromWidget(context: Context, action: Control) {
    // Give the launcher a direct activity PendingIntent if it does not grant a background
    // activity start to this broadcast. Start immediately when the tap still grants it.
    Widgets.renderAll(context, state, directPlay = true)
    try {
      context.startActivity(playerIntent(context, control = action))
    } catch (_: SecurityException) {
      // The newly published PendingIntent can launch from the launcher itself.
    }
  }
}

internal fun playerIntent(context: Context, control: Control?): Intent =
  Intent(Intent.ACTION_VIEW, Uri.parse(
    if (control == null) "blednify://player" else "blednify://surface-action?command=${control.route}"
  ))
    .setClassName(context.packageName, "${context.packageName}.MainActivity")
    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

internal fun activityIntent(context: Context, resume: Boolean): PendingIntent =
  PendingIntent.getActivity(
    context, 0, playerIntent(context, if (resume) Control.TOGGLE else null), PendingIntent.FLAG_IMMUTABLE
  )
