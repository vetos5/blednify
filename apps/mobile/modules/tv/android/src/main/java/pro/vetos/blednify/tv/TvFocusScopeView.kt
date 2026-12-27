package pro.vetos.blednify.tv

import android.content.Context
import android.graphics.Rect
import android.view.FocusFinder
import android.view.View
import android.view.ViewGroup
import android.widget.EditText
import android.widget.HorizontalScrollView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import java.lang.ref.WeakReference

/**
 * A region of the screen that looks after its own focus. It remembers the last control focused in it, gives the focus
 * back there (or to the control marked `tv-first`, or to the first one) when the screen needs it, keeps it inside
 * when `trap` (sheets), and takes nothing while not `active` (screens under another one, hidden tab pages).
 */
class TvFocusScopeView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  var trap = false
  var autoFocus = true
  /** Coming in from outside lands on the marked control, not on the one left last (the navigation rail). */
  var enterPreferred = false
  /** Set as the scope appears or is uncovered: it takes the focus once it has something to take it with. */
  var wants = true
  var active = true
    set(value) {
      if (value && !field) wants = true
      if (!value && field && trap) TvFocus.sheetClosed()
      field = value
      descendantFocusability = if (value) FOCUS_AFTER_DESCENDANTS else FOCUS_BLOCK_DESCENDANTS
    }

  var lastFocused: WeakReference<View>? = null

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    wants = true
    TvFocus.scopes.add(this)
  }

  override fun onDetachedFromWindow() {
    TvFocus.scopes.remove(this)
    if (trap && active) TvFocus.sheetClosed()
    super.onDetachedFromWindow()
  }

  override fun focusSearch(focused: View?, direction: Int): View? {
    if (!trap) {
      val next = super.focusSearch(focused, direction)
      val sideways = direction == FOCUS_LEFT || direction == FOCUS_RIGHT
      if (sideways && !enterPreferred && focused != null && next != null && (TvFocus.onRail(next) || intoAnotherRow(focused, next) || fieldOffLine(focused, next))) {
        // Left of a row's first card is the rail, not a card scrolled out of another row. The rail is focused here
        // and not returned: React Native's ScrollView below us swaps an answer outside it for a hidden card of its own.
        val rail = if (direction == FOCUS_LEFT) TvFocus.scopes.firstOrNull { it.enterPreferred }?.preferred() else null
        rail?.let { post { it.requestFocus() } }
        return focused
      }
      // Up and down stay in the screen or in the rail: at the end of one they don't jump into the other.
      val vertical = direction == FOCUS_UP || direction == FOCUS_DOWN
      if (!vertical || next == null) return next
      var to: View = next
      if (TvFocus.onRail(to) != enterPreferred) {
        // The rail, beside the screen, can look nearer than a control far down it (from a header's back button):
        // search again without it.
        to = FocusFinder.getInstance().findNextFocus(this, focused, direction) ?: return focused
      }
      // Up or down into a row of chips lands on the current one, not on whichever happens to be nearest.
      val row = sidewaysList(to)
      if (row == null || row === sidewaysList(focused ?: return to)) return to
      return marked(row)?.takeIf { TvFocus.usable(it) } ?: to
    }
    return FocusFinder.getInstance().findNextFocus(this, focused, direction) ?: focused
  }

  /** `next` sits in a sideways list that `focused` is not in, out of sight or in another row. */
  private fun intoAnotherRow(focused: View, next: View): Boolean {
    val list = sidewaysList(next) ?: return false
    val from = sidewaysList(focused)
    if (list === from) return false
    val seen = Rect()
    if (!next.getLocalVisibleRect(seen) || seen.width() < next.width) return true
    if (from == null) return false
    val a = IntArray(2)
    val b = IntArray(2)
    focused.getLocationInWindow(a)
    next.getLocationInWindow(b)
    return b[1] >= a[1] + focused.height || a[1] >= b[1] + next.height
  }

  /**
   * A text field offers its caret, not its box, as the place to move to, so one on the next line (a list's filter)
   * can pass for the neighbour left of the first chip.
   */
  private fun fieldOffLine(focused: View, next: View): Boolean {
    if (next !is EditText) return false
    val a = IntArray(2)
    val b = IntArray(2)
    focused.getLocationInWindow(a)
    next.getLocationInWindow(b)
    return b[1] >= a[1] + focused.height || a[1] >= b[1] + next.height
  }

  /**
   * The text field an up or down move from `old` to `new` went past. A field offers its caret, at its left end, as the
   * place to move to, so from a control at its right end (a switch above it) it looks out of line.
   */
  fun passedOver(old: View, new: View, down: Boolean): View? {
    if (new is EditText || !contains(old) || !contains(new)) return null
    val all = ArrayList<View>()
    addFocusables(all, FOCUS_FORWARD)
    val from = windowRect(old)
    val to = windowRect(new)
    return all
      .filter { it is EditText && it !== old && TvFocus.usable(it) }
      .map { it to windowRect(it) }
      .filter { (_, at) ->
        at.left < from.right && at.right > from.left &&
          if (down) at.top >= from.bottom && at.bottom <= to.top else at.bottom <= from.top && at.top >= to.bottom
      }
      .minByOrNull { (_, at) -> if (down) at.top else -at.bottom }
      ?.first
  }

  private fun windowRect(view: View): Rect {
    val spot = IntArray(2)
    view.getLocationInWindow(spot)
    return Rect(spot[0], spot[1], spot[0] + view.width, spot[1] + view.height)
  }

  private fun sidewaysList(view: View): HorizontalScrollView? {
    var parent = view.parent
    while (parent != null) {
      if (parent is HorizontalScrollView) return parent
      parent = parent.parent
    }
    return null
  }

  fun contains(view: View?): Boolean {
    var parent = view?.parent
    while (parent != null) {
      if (parent === this) return true
      parent = parent.parent
    }
    return false
  }

  /** React keeps `nativeID` in this tag; looked up by name, as a library's `R` isn't ours to import. */
  private val nativeIdTag = resources.getIdentifier("view_tag_native_id", "id", context.packageName)

  fun preferred(): View? = marked(this)?.takeIf { TvFocus.usable(it) }

  private fun marked(view: View): View? {
    if (nativeIdTag != 0 && view.getTag(nativeIdTag) == FIRST_ID) return view
    if (view is ViewGroup) for (i in 0 until view.childCount) marked(view.getChildAt(i))?.let { return it }
    return null
  }

  /** The control to start on: the marked one, else the topmost below the header row (a text field last), else the topmost. */
  fun first(): View? {
    preferred()?.let { return it }
    val all = ArrayList<View>()
    addFocusables(all, FOCUS_FORWARD)
    val own = IntArray(2)
    getLocationInWindow(own)
    val header = own[1] + (HEADER_DP * resources.displayMetrics.density).toInt()
    val spot = IntArray(2)
    val placed = all
      .filter { it !== this && TvFocus.usable(it) && !TvFocus.scrolls(it) && !TvFocus.holder(it) }
      .map {
        it.getLocationInWindow(spot)
        Triple(it, spot[1], spot[0])
      }
      .filter { it.second >= own[1] }
      .sortedWith(compareBy({ it.second }, { it.third }))
    val below = placed.filter { it.second >= header }
    return (below.firstOrNull { it.first !is EditText } ?: below.firstOrNull() ?: placed.firstOrNull())?.first
  }

  fun depth(): Int {
    var n = 0
    var parent: ViewGroup? = this.parent as? ViewGroup
    while (parent != null) {
      n++
      parent = parent.parent as? ViewGroup
    }
    return n
  }

  companion object {
    /** React's `nativeID` of the control a screen starts on. */
    const val FIRST_ID = "tv-first"
    private const val HEADER_DP = 64
  }
}
