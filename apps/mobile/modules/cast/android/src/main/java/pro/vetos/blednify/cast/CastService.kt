package pro.vetos.blednify.cast

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.ComponentName
import android.content.Intent
import android.content.ServiceConnection
import android.media.MediaMetadata
import android.media.VolumeProvider
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.view.KeyEvent
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import expo.modules.audio.service.AudioControlsService
import expo.modules.audio.service.AudioPlaybackServiceBinder

@Suppress("DEPRECATION")
@OptIn(UnstableApi::class)
class CastService : Service() {
    private lateinit var session: MediaSession
    private var library: AudioControlsService? = null
    private var bound = false
    private val libraryPlayer = CastLibraryPlayer(::control) { volumeCommand?.invoke(it / 100.0) }
    private val libraryConnection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName, binder: IBinder) {
            library = (binder as? AudioPlaybackServiceBinder)?.service
            library?.setExternalPlayer(libraryPlayer)
            libraryPlayer.update(surface, level)
        }

        override fun onServiceDisconnected(name: ComponentName) { library = null }
    }
    private val volumeProvider = object : VolumeProvider(VOLUME_CONTROL_ABSOLUTE, 100, 100) {
        override fun onSetVolumeTo(volume: Int) { changeVolume(volume) }
        override fun onAdjustVolume(direction: Int) { changeVolume(currentVolume + direction * 4) }
        private fun changeVolume(volume: Int) {
            val target = volume.coerceIn(0, 100)
            setCurrentVolume(target)
            volumeCommand?.invoke(target / 100.0)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "Cast playback", NotificationManager.IMPORTANCE_LOW))
        session = MediaSession(this, "Blednify Cast").apply {
            setPlaybackToRemote(volumeProvider)
            setCallback(object : MediaSession.Callback() {
                override fun onPlay() = control("play")
                override fun onPause() = control("pause")
                override fun onStop() = control("stop")
                override fun onCustomAction(action: String, extras: Bundle?) {
                    if (action == STOP) control("stop")
                }
                override fun onSkipToNext() = control("next")
                override fun onSkipToPrevious() = control("previous")
                override fun onSeekTo(pos: Long) = control("seek", pos)
                // Android's own handling counts only PLAYING as playing, so it answers a song that is loading with
                // play. A play/pause key then has to pause it.
                override fun onMediaButtonEvent(intent: Intent): Boolean {
                    val key = intent.getParcelableExtra<KeyEvent>(Intent.EXTRA_KEY_EVENT)
                    val toggle = key?.keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || key?.keyCode == KeyEvent.KEYCODE_HEADSETHOOK
                    if (key == null || !toggle || surface.state != "BUFFERING" && surface.state != "LOADING") {
                        return super.onMediaButtonEvent(intent)
                    }
                    if (key.action == KeyEvent.ACTION_DOWN && key.repeatCount == 0) control("pause")
                    return true
                }
            })
            isActive = true
        }
        instance = this
        bound = bindService(Intent(this, AudioControlsService::class.java)
            .setAction(AudioControlsService.ACTION_BIND_LOCAL), libraryConnection, BIND_AUTO_CREATE)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        intent?.action?.takeIf { it.startsWith(ACTION) }?.let { control(it.removePrefix(ACTION)) }
        startForeground(NOTIFICATION, render(surface))
        return START_NOT_STICKY
    }

    private fun control(command: String, position: Long = 0) {
        controls?.invoke(command, position.toDouble())
    }

    private fun render(view: CastLibraryPlayer.View): Notification {
        val playing = view.state == "PLAYING"
        // Loading and buffering are on the way to playing (a paused load arrives as PAUSED): Pause is what to offer.
        val wanted = playing || view.state == "BUFFERING" || view.state == "LOADING"
        val state = when (view.state) {
            "PLAYING" -> PlaybackState.STATE_PLAYING
            "BUFFERING", "LOADING" -> PlaybackState.STATE_BUFFERING
            else -> PlaybackState.STATE_PAUSED
        }
        libraryPlayer.update(view, level)
        session.setMetadata(MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, view.title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, view.artist)
            .putString(MediaMetadata.METADATA_KEY_ART_URI, view.artwork)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, view.duration)
            .build())
        session.setPlaybackState(PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or
                PlaybackState.ACTION_SEEK_TO or PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS or PlaybackState.ACTION_STOP)
            // Android 13 and later build the media card from the session, and give ACTION_STOP no button.
            .addCustomAction(STOP, "Stop casting", android.R.drawable.ic_menu_close_clear_cancel)
            .setState(state, view.position, if (playing) 1f else 0f, SystemClock.elapsedRealtime())
            .build())
        volumeProvider.setCurrentVolume(level)
        val launch = packageManager.getLaunchIntentForPackage(packageName)?.let {
            PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        }
        fun action(command: String, icon: Int, label: String) = Notification.Action.Builder(
            android.graphics.drawable.Icon.createWithResource(this, icon), label,
            PendingIntent.getService(this, 0, Intent(this, CastService::class.java).setAction(ACTION + command),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT),
        ).build()
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(view.title.ifBlank { "Blednify" })
            .setContentText("Playing on $device")
            .setSubText(view.artist)
            .setContentIntent(launch)
            .setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(action("previous", android.R.drawable.ic_media_previous, "Previous"))
            .addAction(if (wanted) action("pause", android.R.drawable.ic_media_pause, "Pause")
                else action("play", android.R.drawable.ic_media_play, "Play"))
            .addAction(action("next", android.R.drawable.ic_media_next, "Next"))
            .addAction(action(STOP, android.R.drawable.ic_menu_close_clear_cancel, "Stop casting"))
            .setStyle(Notification.MediaStyle().setMediaSession(session.sessionToken).setShowActionsInCompactView(0, 1, 2))
            .build()
    }

    override fun onDestroy() {
        if (instance === this) instance = null
        library?.setExternalPlayer(null)
        if (bound) unbindService(libraryConnection)
        libraryPlayer.release()
        session.release()
        super.onDestroy()
    }

    companion object {
        private const val CHANNEL = "blednify-cast"
        private const val NOTIFICATION = 400
        private const val ACTION = "pro.vetos.blednify.cast."
        private const val STOP = "stop"
        private val main = Handler(Looper.getMainLooper())
        private var instance: CastService? = null
        @Volatile private var surface = CastLibraryPlayer.View()
        @Volatile private var level = 100
        @Volatile private var device = ""
        @Volatile private var controls: ((String, Double) -> Unit)? = null
        @Volatile private var volumeCommand: ((Double) -> Unit)? = null

        internal fun attach(name: String, control: (String, Double) -> Unit, volume: (Double) -> Unit) {
            device = name
            controls = control
            volumeCommand = volume
            surface = CastLibraryPlayer.View()
        }

        internal fun setVolume(value: Double) {
            level = (value * 100).toInt().coerceIn(0, 100)
            main.post { instance?.volumeProvider?.setCurrentVolume(level) }
        }

        internal fun publish(key: String, title: String, artist: String, duration: Long, position: Long, state: String, artwork: String?) {
            surface = CastLibraryPlayer.View(key, title, artist, duration, position, state, artwork)
            main.post { instance?.let { it.getSystemService(NotificationManager::class.java).notify(NOTIFICATION, it.render(surface)) } }
        }

        internal fun detach() {
            controls = null
            volumeCommand = null
        }
    }
}
