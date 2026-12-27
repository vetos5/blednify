package pro.vetos.blednify.tv

import android.content.Intent
import android.content.pm.ActivityInfo
import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Android TV: what stock React Native lacks for a remote. A visible focus ring, focus scopes (first focus, restore,
 * trap, block), the Menu key and a held OK as a long press, keys a focused control keeps for itself (seek), and the
 * one-time pairing page (PairServer). Phones never call any of it.
 */
class TvModule : Module() {
  private val main = Handler(Looper.getMainLooper())

  private fun onMain(block: () -> Unit) {
    main.post(block)
  }

  override fun definition() = ModuleDefinition {
    Name("BlednifyTv")

    Events("onKey", "onPair")

    OnCreate {
      TvFocus.emit = { key, repeat -> sendEvent("onKey", mapOf("key" to key, "repeat" to repeat)) }
    }

    OnDestroy {
      PairServer.stop()
      TvFocus.emit = null
    }

    OnActivityEntersForeground {
      appContext.currentActivity?.let { activity -> onMain { TvFocus.attach(activity) } }
    }

    /** Called once by the TV shell: hooks the window up and sets the ring's colour (ARGB). */
    Function("setup") { color: Int ->
      onMain {
        TvFocus.setColor(color)
        appContext.currentActivity?.let { activity ->
          activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
          TvFocus.attach(activity)
        }
      }
    }

    /** The keys the focused control handles itself; they stop moving focus and arrive as `onKey`. */
    Function("setCaptured") { keys: List<String> ->
      onMain { TvFocus.captured = keys.toSet() }
    }

    /** Whether any app here can pick a file (most TVs have none). */
    Function("hasFilePicker") {
      val context = appContext.reactContext ?: return@Function false
      val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("audio/*")
      // TV images answer with a stub that only says no app can.
      context.packageManager.queryIntentActivities(intent, 0)
        .any { !it.activityInfo.packageName.endsWith(".frameworkpackagestubs") }
    }

    /** Serves the pairing page on the local network and returns the port. */
    AsyncFunction("startPairing") { html: String ->
      PairServer.start(html) { id, body -> sendEvent("onPair", mapOf("id" to id, "body" to body)) }
    }

    Function("answerPairing") { id: Int, status: Int, body: String ->
      PairServer.answer(id, status, body)
    }

    Function("stopPairing") {
      PairServer.stop()
    }

    View(TvFocusScopeView::class) {
      Prop("trap") { view: TvFocusScopeView, value: Boolean -> view.trap = value }
      Prop("active") { view: TvFocusScopeView, value: Boolean -> view.active = value }
      Prop("autoFocus") { view: TvFocusScopeView, value: Boolean -> view.autoFocus = value }
      Prop("enterPreferred") { view: TvFocusScopeView, value: Boolean -> view.enterPreferred = value }
    }
  }
}
