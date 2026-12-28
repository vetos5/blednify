package pro.vetos.blednify.cast

import android.net.Uri
import android.os.Looper
import android.os.SystemClock
import androidx.media3.common.C
import androidx.media3.common.DeviceInfo
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.SimpleBasePlayer
import androidx.media3.common.util.UnstableApi
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture

@UnstableApi
internal class CastLibraryPlayer(
    private val control: (String, Long) -> Unit,
    private val setVolume: (Int) -> Unit,
) : SimpleBasePlayer(Looper.getMainLooper()) {
    data class View(val key: String = "", val title: String = "", val artist: String = "", val duration: Long = 0,
        val position: Long = 0, val state: String = "PAUSED", val artwork: String? = null,
        val at: Long = SystemClock.elapsedRealtime())

    private var view = View()
    private var volume = 100
    private var lastAudibleVolume = 100

    private val commands = Player.Commands.Builder().addAll(
        Player.COMMAND_PLAY_PAUSE, Player.COMMAND_PREPARE, Player.COMMAND_STOP, Player.COMMAND_RELEASE,
        Player.COMMAND_SET_MEDIA_ITEM, Player.COMMAND_CHANGE_MEDIA_ITEMS,
        Player.COMMAND_GET_CURRENT_MEDIA_ITEM, Player.COMMAND_GET_TIMELINE, Player.COMMAND_GET_METADATA,
        Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM, Player.COMMAND_SEEK_TO_NEXT, Player.COMMAND_SEEK_TO_PREVIOUS,
        Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM, Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
        Player.COMMAND_GET_DEVICE_VOLUME, Player.COMMAND_SET_DEVICE_VOLUME_WITH_FLAGS,
        Player.COMMAND_ADJUST_DEVICE_VOLUME_WITH_FLAGS,
    ).build()

    fun update(next: View, level: Int) {
        view = next
        volume = level
        if (level > 0) lastAudibleVolume = level
        invalidateState()
    }

    override fun getState(): State {
        val current = view
        val playing = current.state == "PLAYING"
        val item = MediaItem.Builder().setMediaId(current.key).setMediaMetadata(MediaMetadata.Builder()
            .setTitle(current.title).setArtist(current.artist)
            .setArtworkUri(current.artwork?.let(Uri::parse)).build()).build()
        val state = State.Builder().setAvailableCommands(commands)
            .setDeviceInfo(DeviceInfo.Builder(DeviceInfo.PLAYBACK_TYPE_REMOTE).setMinVolume(0).setMaxVolume(100).build())
            .setDeviceVolume(volume)
            .setIsDeviceMuted(volume == 0)
            // Loading and buffering count as wanting to play: a headset or the lock screen then sends pause, not play.
            .setPlayWhenReady(playing || current.state == "BUFFERING" || current.state == "LOADING",
                Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
        if (current.key.isEmpty()) return state.setPlaybackState(Player.STATE_IDLE).build()
        val durationUs = if (current.duration > 0) current.duration * 1000 else C.TIME_UNSET
        val period = MediaItemData.Builder(current.key).setMediaItem(item)
            .setMediaMetadata(item.mediaMetadata).setDurationUs(durationUs).setIsSeekable(true).build()
        val position = current.position + if (playing) SystemClock.elapsedRealtime() - current.at else 0L
        return state.setPlaylist(listOf(period)).setCurrentMediaItemIndex(0)
            .setContentPositionMs(position.coerceIn(0, current.duration.takeIf { it > 0 } ?: Long.MAX_VALUE))
            .setPlaybackState(if (current.state in setOf("BUFFERING", "LOADING")) Player.STATE_BUFFERING else Player.STATE_READY)
            .build()
    }

    override fun handleSetPlayWhenReady(playWhenReady: Boolean): ListenableFuture<*> {
        control(if (playWhenReady) "play" else "pause", 0)
        return Futures.immediateVoidFuture()
    }

    override fun handleSeek(mediaItemIndex: Int, positionMs: Long, seekCommand: Int): ListenableFuture<*> {
        when (seekCommand) {
            Player.COMMAND_SEEK_TO_NEXT, Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM -> control("next", 0)
            Player.COMMAND_SEEK_TO_PREVIOUS, Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM -> control("previous", 0)
            else -> if (positionMs >= 0) control("seek", positionMs)
        }
        return Futures.immediateVoidFuture()
    }

    override fun handleStop(): ListenableFuture<*> {
        control("stop", 0)
        return Futures.immediateVoidFuture()
    }

    override fun handleRelease(): ListenableFuture<*> = Futures.immediateVoidFuture()

    override fun handlePrepare(): ListenableFuture<*> = Futures.immediateVoidFuture()

    override fun handleSetDeviceVolume(deviceVolume: Int, flags: Int): ListenableFuture<*> {
        setVolume(deviceVolume)
        return Futures.immediateVoidFuture()
    }

    override fun handleIncreaseDeviceVolume(flags: Int): ListenableFuture<*> =
        handleSetDeviceVolume((volume + 4).coerceAtMost(100), flags)

    override fun handleDecreaseDeviceVolume(flags: Int): ListenableFuture<*> =
        handleSetDeviceVolume((volume - 4).coerceAtLeast(0), flags)

    override fun handleSetDeviceMuted(muted: Boolean, flags: Int): ListenableFuture<*> =
        handleSetDeviceVolume(if (muted) 0 else lastAudibleVolume, flags)
}
