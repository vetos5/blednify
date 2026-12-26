package pro.vetos.blednify.tv

import android.content.Context
import android.view.FocusFinder
import android.view.View
import android.view.ViewGroup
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
      // Up and down stay in the screen: at the end of a list they don't jump to the rail, which is left of it.
      val vertical = direction == FOCUS_UP || direction == FOCUS_DOWN
      return if (vertical && !enterPreferred && next != null && TvFocus.onRail(next)) focused else next
    }
    return FocusFinder.getInstance().findNextFocus(this, focused, direction) ?: focused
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

  /** The control to start on: the marked one, else the topmost below the header row, else the topmost. */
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
    return (placed.firstOrNull { it.second >= header } ?: placed.firstOrNull())?.first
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
    private const val HEADER_DP = 96
  }
}
