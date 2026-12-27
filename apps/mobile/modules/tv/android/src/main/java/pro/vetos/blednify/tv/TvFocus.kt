package pro.vetos.blednify.tv

import android.app.Activity
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.drawable.Drawable
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.Window
import android.widget.EditText
import android.widget.HorizontalScrollView
import android.widget.ScrollView
import java.lang.ref.WeakReference
import java.util.Collections
import java.util.WeakHashMap

/**
 * The window's focus, one place for all of it (main thread only):
 * a ring around the focused view, drawn over everything, so no component has to draw its own;
 * the focused view scrolled clear of its list's edges;
 * the scopes' first focus, restore and re-entry;
 * the remote's keys that need more than Android gives: Menu, a held OK, and keys a control keeps.
 */
object TvFocus {
  var emit: ((String, Int) -> Unit)? = null
  var captured: Set<String> = emptySet()
  val scopes: MutableSet<TvFocusScopeView> = Collections.newSetFromMap(WeakHashMap())

  private val main = Handler(Looper.getMainLooper())
  private val ring = Ring()
  private var window: WeakReference<Window>? = null
  private var observed: WeakReference<View>? = null
  private var lastCheck = 0L
  private var lastMove = 0L
  /** The last arrow key, when it was up or down: its direction. */
  private var step = 0

  /** The view focused by a scope on its own, until the person presses a key. */
  private var autoPlaced: WeakReference<View>? = null
  private val check = Runnable {
    lastCheck = SystemClock.uptimeMillis()
    ensure()
  }

  fun setColor(color: Int) {
    ring.color = color
    window?.get()?.decorView?.invalidate()
  }

  fun attach(activity: Activity) {
    val w = activity.window ?: return
    if (w.callback !is Keys) w.callback = Keys(w.callback, w)
    window = WeakReference(w)
    val decor = w.decorView
    if (observed?.get() === decor) return
    observed = WeakReference(decor)
    ring.density = decor.resources.displayMetrics.density
    decor.overlay.add(ring)
    decor.viewTreeObserver.addOnGlobalFocusChangeListener(onFocus)
    decor.viewTreeObserver.addOnPreDrawListener(onDraw)
    // A screen drawn behind the splash gets no further frame: look again once the window can take the focus.
    decor.viewTreeObserver.addOnWindowFocusChangeListener { focused -> if (focused) main.postDelayed(check, CHECK_MS) }
    // This may come after the first screen has settled and draws no more.
    main.postDelayed(check, CHECK_MS)
  }

  private val onFocus = ViewTreeObserver.OnGlobalFocusChangeListener { old, new ->
    if (new != null) {
      // The focus fell onto the rail with no arrow key behind it: the focused control was redrawn away.
      if (onRail(new) && SystemClock.uptimeMillis() - lastMove > KEY_MS) takeBack()
      if (old != null && step != 0 && SystemClock.uptimeMillis() - lastMove < KEY_MS) stopOnField(old, new)
      entered(old, new)
      // Under a sheet, a focus that strays outside it (Android's pick as the sheet swaps its content) is not the
      // screen's: it must still come back to the control that opened the sheet.
      val sheetUp = scopes.any { it.trap && it.active }
      // Nor is Android's pick when the focused view is removed (a sheet closing on a screen with no rail).
      val fallen = old == null || !old.isAttachedToWindow
      for (scope in scopes) {
        if ((sheetUp && !scope.trap) || (fallen && scope.wants)) continue
        if (scope.contains(new) && !scrolls(new) && !holder(new)) {
          scope.lastFocused = WeakReference(new)
          scope.wants = false
        }
      }
      new.post {
        if (!new.isFocused) return@post
        // Android may hand the focus to a wrapper around the controls: pass it on without waiting for a redraw.
        if (holder(new)) ensure() else if (idle(new)) leave(new) else comfort(new)
      }
    }
  }

  private val onDraw = ViewTreeObserver.OnPreDrawListener {
    place()
    // At most every CHECK_MS, and once more after the last frame.
    main.removeCallbacks(check)
    main.postDelayed(check, maxOf(0L, lastCheck + CHECK_MS - SystemClock.uptimeMillis()))
    true
  }

  // --- Scopes ----------------------------------------------------------------------------------

  /** The focus came into a scope from outside it: back to where it was, or to its marked control. */
  private fun entered(old: View?, new: View) {
    if (old == null || !old.isAttachedToWindow) return
    val entering = scopes.filter { it.active && it.contains(new) && !it.contains(old) }.sortedByDescending { it.depth() }
    for (scope in entering) {
      if (scope.trap) continue
      val back = if (scope.enterPreferred) scope.preferred() else scope.lastFocused?.get()?.takeIf { usable(it) && scope.contains(it) && onScreen(it) }
      if (back != null && back !== new) {
        main.post { if (new.isFocused) back.requestFocus() }
        return
      }
    }
  }

  private fun stopOnField(old: View, new: View) {
    if (!old.isAttachedToWindow) return
    val scope = scopes.filter { it.active && it.contains(new) }.maxByOrNull { it.depth() } ?: return
    val field = scope.passedOver(old, new, step > 0) ?: return
    step = 0
    main.post { if (new.isFocused) field.requestFocus() }
  }

  fun onRail(view: View) = scopes.any { it.enterPreferred && it.contains(view) }

  /** Android drops the focus on the rail when a sheet goes: the screen under it takes it back. */
  fun sheetClosed() = takeBack()

  private fun takeBack() {
    for (scope in scopes) if (!scope.trap && scope.active && scope.autoFocus) scope.wants = true
    main.postDelayed(check, CHECK_MS)
  }

  /** Gives the focus to whoever should have it: a sheet always, a screen when nothing usable is focused. */
  private fun ensure() {
    val decor = window?.get()?.decorView ?: return
    if (!decor.hasWindowFocus()) return
    val current = decor.findFocus()
    val live = scopes.filter { it.active && it.autoFocus && it.isAttachedToWindow && it.isShown }
    val sheets = live.filter { it.trap }
    val front = (if (sheets.isNotEmpty()) sheets else live).sortedByDescending { it.depth() }

    // A screen just opened or come back to: Android may have parked the focus on the rail meanwhile.
    for (scope in front) {
      if (!scope.wants) continue
      val back = scope.remembered()
      val target = back ?: scope.first() ?: continue
      if (target === current || target.requestFocus()) {
        scope.wants = false
        scope.lastFocused = WeakReference(target)
        settled(target, back)
      }
      return
    }

    val scope = front.firstOrNull { it.contains(current) || it.first() != null } ?: return
    val fine = current != null && usable(current) && !holder(current)
    if (fine && scope.contains(current)) {
      // Content that loaded after the first focus (the marked control, or a section above the guess): move to it,
      // unless a key was pressed since.
      if (current === autoPlaced?.get()) {
        val wanted = scope.first()
        if (wanted != null && wanted !== current && wanted.requestFocus()) autoPlaced = WeakReference(wanted)
      }
      return
    }
    if (fine && !scope.trap) return
    val back = scope.remembered()
    val target = back ?: scope.first()
    if (target != null && target.requestFocus()) settled(target, back)
  }

  /** Only a first guess may later be traded for the marked control; a focus given back where it was stays there. */
  private fun settled(target: View, back: View?) {
    autoPlaced = if (back == null || back === autoPlaced?.get()) WeakReference(target) else null
  }

  private fun TvFocusScopeView.remembered() = lastFocused?.get()?.takeIf { usable(it) && contains(it) }

  fun usable(view: View): Boolean {
    // A disabled button (Play on an empty playlist) refuses the focus: pick another.
    if (!view.isAttachedToWindow || !view.isShown || !view.isFocusable || !view.isEnabled || view.width <= 0 || view.height <= 0) return false
    var parent = view.parent
    while (parent is ViewGroup) {
      if (parent.descendantFocusability == ViewGroup.FOCUS_BLOCK_DESCENDANTS) return false
      parent = parent.parent
    }
    return true
  }

  fun scrolls(view: View) = view is ScrollView || view is HorizontalScrollView

  /**
   * A list, or a page-sized wrapper (the tabs' pager), around controls only passes the focus on. A page of text with
   * no controls of its own (plain lyrics) takes it itself, and so does a row with a button inside.
   */
  fun holder(view: View): Boolean {
    if (view !is ViewGroup) return false
    if (!scrolls(view)) {
      val root = view.rootView
      if (view.width.toLong() * view.height * 2 < root.width.toLong() * root.height) return false
    }
    val inside = ArrayList<View>()
    view.addFocusables(inside, View.FOCUS_FORWARD)
    return inside.any { it !== view }
  }

  /** A list with nothing to stop on and nowhere to scroll (an empty playlist's): a ring around it says nothing. */
  private fun idle(view: View) = view is ScrollView && !holder(view) && !view.canScrollVertically(1) && !view.canScrollVertically(-1)

  private fun leave(view: View) {
    val scope = scopes.filter { it.active && it.contains(view) }.maxByOrNull { it.depth() } ?: return
    (scope.remembered() ?: scope.first())?.requestFocus()
  }

  /** Faded out (the player's hidden controls): no ring around what can't be seen. */
  private fun faded(view: View): Boolean {
    var alpha = 1f
    var at: View? = view
    while (at != null) {
      alpha *= at.alpha
      at = at.parent as? View
    }
    return alpha < 0.05f
  }

  private fun onScreen(view: View) = view.getGlobalVisibleRect(Rect())

  // --- Ring and scrolling ----------------------------------------------------------------------

  private val spot = Rect()

  private fun place() {
    val decor = window?.get()?.decorView ?: return
    val view = decor.findFocus()
    var radius = 0f
    val shown = view != null && view !== decor && !holder(view) && view.isShown && !faded(view) && framed(view).getGlobalVisibleRect(spot)
    if (shown) {
      val outline = Outline()
      view!!.outlineProvider?.getOutline(view, outline)
      radius = outline.radius.takeIf { it > 0 } ?: (10 * ring.density)
      radius = minOf(radius, spot.width() / 2f, spot.height() / 2f)
    } else {
      spot.setEmpty()
    }
    if (ring.update(spot, radius)) decor.invalidate()
  }

  /** A text field drawn inside its own pill (search) is ringed as the pill. */
  private fun framed(view: View): View {
    val parent = view.parent as? View ?: return view
    return if (view is EditText && parent.height <= view.height * 3 / 2) parent else view
  }

  /** Keeps the focused row or card clear of its list's edges, so what comes next is already in view. */
  private fun comfort(view: View) {
    var parent = view.parent
    while (parent is ViewGroup) {
      if (parent is ScrollView) {
        val rect = Rect()
        view.getDrawingRect(rect)
        parent.offsetDescendantRectToMyCoords(view, rect)
        val to = comfortable(rect.top, rect.bottom, parent.scrollY, parent.height, parent.getChildAt(0)?.height ?: 0)
        if (to != parent.scrollY) parent.smoothScrollTo(parent.scrollX, to)
      } else if (parent is HorizontalScrollView) {
        val rect = Rect()
        view.getDrawingRect(rect)
        parent.offsetDescendantRectToMyCoords(view, rect)
        val to = comfortable(rect.left, rect.right, parent.scrollX, parent.width, parent.getChildAt(0)?.width ?: 0)
        if (to != parent.scrollX) parent.smoothScrollTo(to, parent.scrollY)
      }
      parent = parent.parent
    }
  }

  private fun comfortable(start: Int, end: Int, scroll: Int, size: Int, content: Int): Int {
    val margin = maxOf(0, minOf((size * 0.22f).toInt(), (size - (end - start)) / 2))
    var to = scroll
    if (start - margin < to) to = start - margin else if (end + margin > to + size) to = end + margin - size
    return to.coerceIn(0, maxOf(0, content - size))
  }

  // --- Keys ------------------------------------------------------------------------------------

  private class Keys(private val next: Window.Callback, private val window: Window) : Window.Callback by next {
    private var held: Runnable? = null
    private var long = false

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
      val down = event.action == KeyEvent.ACTION_DOWN
      if (event.keyCode in KeyEvent.KEYCODE_DPAD_UP..KeyEvent.KEYCODE_DPAD_RIGHT) {
        lastMove = SystemClock.uptimeMillis()
        step = when (event.keyCode) {
          KeyEvent.KEYCODE_DPAD_UP -> -1
          KeyEvent.KEYCODE_DPAD_DOWN -> 1
          else -> 0
        }
      }
      if (down) {
        // The person is steering now: nothing still loading may take the focus from them.
        for (scope in scopes) if (scope.active && scope.isShown) scope.wants = false
        autoPlaced = null
        if (event.repeatCount == 0) emit?.invoke("any", 0)
      }
      val name = when (event.keyCode) {
        // OK only when a control asked for it (a fader takes hold with it).
        KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER, KeyEvent.KEYCODE_BUTTON_A -> "select"
        KeyEvent.KEYCODE_DPAD_LEFT -> "left"
        KeyEvent.KEYCODE_DPAD_RIGHT -> "right"
        KeyEvent.KEYCODE_DPAD_UP -> "up"
        KeyEvent.KEYCODE_DPAD_DOWN -> "down"
        else -> null
      }
      if (name != null && name in captured) {
        emit?.invoke(if (down) name else "${name}Up", event.repeatCount)
        return true
      }
      return when (event.keyCode) {
        // The media session leaves the wind keys unanswered: the app seeks itself while it is in front.
        KeyEvent.KEYCODE_MEDIA_FAST_FORWARD, KeyEvent.KEYCODE_MEDIA_REWIND -> {
          if (down) emit?.invoke(if (event.keyCode == KeyEvent.KEYCODE_MEDIA_REWIND) "rewind" else "forward", event.repeatCount)
          true
        }
        KeyEvent.KEYCODE_MENU -> {
          if (down && event.repeatCount == 0) menu()
          true
        }
        KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER, KeyEvent.KEYCODE_BUTTON_A -> select(event)
        else -> next.dispatchKeyEvent(event)
      }
    }

    private fun menu() {
      val view = window.decorView.findFocus()
      if ("menu" in captured || view == null || view is EditText) emit?.invoke("menu", 0) else longPress(view)
    }

    /** A short OK is Android's own click; a held one is the long press a finger would give. */
    private fun select(event: KeyEvent): Boolean {
      val view = window.decorView.findFocus()
      if (view == null || view is EditText) return next.dispatchKeyEvent(event)
      if (event.action == KeyEvent.ACTION_DOWN) {
        if (event.repeatCount == 0) {
          long = false
          held?.let { main.removeCallbacks(it) }
          val first = KeyEvent(event)
          held = Runnable { takeOver(view, first) }.also { main.postDelayed(it, HOLD_MS) }
          return next.dispatchKeyEvent(event)
        }
        if (!long && event.flags and KeyEvent.FLAG_LONG_PRESS != 0) takeOver(view, event)
        return true
      }
      held?.let { main.removeCallbacks(it) }
      held = null
      if (long) {
        long = false
        return true
      }
      // What OK did may push its own control half off the screen (Home adds a row above it).
      main.postDelayed({ window.decorView.findFocus()?.let { if (!holder(it)) comfort(it) } }, SETTLE_MS)
      return next.dispatchKeyEvent(event)
    }

    private fun takeOver(view: View, event: KeyEvent) {
      held?.let { main.removeCallbacks(it) }
      held = null
      if (long || !view.isFocused) return
      long = true
      // A cancelled release: the view drops its pressed state and does not click.
      next.dispatchKeyEvent(
        KeyEvent(
          event.downTime, SystemClock.uptimeMillis(), KeyEvent.ACTION_UP, event.keyCode, 0, event.metaState,
          event.deviceId, event.scanCode, KeyEvent.FLAG_CANCELED,
        ),
      )
      longPress(view)
    }

    /** A finger held on the view and then slid away: its long press fires, its press never does. */
    private fun longPress(view: View) {
      val rect = Rect()
      if (!view.getGlobalVisibleRect(rect)) return
      val start = SystemClock.uptimeMillis()
      touch(start, MotionEvent.ACTION_DOWN, rect)
      main.postDelayed({ touch(start, MotionEvent.ACTION_CANCEL, rect) }, TOUCH_MS)
    }

    private fun touch(start: Long, action: Int, rect: Rect) {
      val event = MotionEvent.obtain(start, SystemClock.uptimeMillis(), action, rect.exactCenterX(), rect.exactCenterY(), 0)
      event.source = InputDevice.SOURCE_TOUCHSCREEN
      window.decorView.dispatchTouchEvent(event)
      event.recycle()
    }

    // Java's default methods are not delegated by Kotlin.
    override fun onPointerCaptureChanged(hasCapture: Boolean) = next.onPointerCaptureChanged(hasCapture)

    override fun onProvideKeyboardShortcuts(
      data: MutableList<android.view.KeyboardShortcutGroup>?,
      menu: android.view.Menu?,
      deviceId: Int,
    ) = next.onProvideKeyboardShortcuts(data, menu, deviceId)
  }

  /** Accent ring just outside the focused view, with a gap, so it also shows around an accent button. */
  private class Ring : Drawable() {
    var color = 0
    var density = 1f
    private val rect = RectF()
    private var radius = 0f
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }

    fun update(to: Rect, corner: Float): Boolean {
      val next = RectF(to)
      if (next == rect && corner == radius) return false
      rect.set(next)
      radius = corner
      setBounds(0, 0, 10_000, 10_000)
      return true
    }

    override fun draw(canvas: Canvas) {
      if (rect.isEmpty || color == 0) return
      val out = 3.5f * density
      val box = RectF(rect).apply { inset(-out, -out) }
      val corner = radius + out
      // A dark accent (a light theme's) is lost on the player's dark page: a light rim carries it there.
      paint.color = if (Color.luminance(color) < 0.12f) 0xd9ffffff.toInt() else 0x80000000.toInt()
      paint.strokeWidth = 5.5f * density
      canvas.drawRoundRect(box, corner, corner, paint)
      paint.color = color
      paint.strokeWidth = 3f * density
      canvas.drawRoundRect(box, corner, corner, paint)
    }

    override fun setAlpha(alpha: Int) {}

    override fun setColorFilter(filter: ColorFilter?) {}

    @Deprecated("Deprecated in Java")
    override fun getOpacity() = PixelFormat.TRANSLUCENT
  }

  private const val CHECK_MS = 120L
  /** How long after an arrow key a focus change still counts as the person's. */
  private const val KEY_MS = 400L
  private const val HOLD_MS = 450L
  private const val TOUCH_MS = 700L
  private const val SETTLE_MS = 600L
}
