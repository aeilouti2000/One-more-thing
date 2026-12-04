package expo.modules.liquidglass

import android.content.Context
import android.graphics.Canvas
import android.graphics.RenderNode
import android.os.Build
import android.view.View
import androidx.annotation.RequiresApi
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/**
 * Wraps the page that glass surfaces show through.
 *
 * While it draws its children it also keeps what they drew as a display list
 * (the list of drawing commands the GPU replays; not a screenshot). A
 * [LiquidGlassView] replays that list inside its own shape, so the page behind
 * the glass is always the live one, at full sharpness, with no copy made.
 *
 * A glass surface must never sit inside the target it shows: the target would
 * then contain itself. [LiquidGlassView] checks for that and stays plain.
 */
class LiquidGlassTargetView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  // In its own class so phones older than Android 12 never load RenderNode.
  private val recorder: TargetRecorder? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) TargetRecorder() else null

  /** The children's display list (a RenderNode), or null before the first draw and on old phones. */
  internal val contentNode: Any?
    get() = recorder?.takeIf { it.recorded }?.node

  /**
   * Goes up each time something inside may have drawn differently: the
   * children recorded again, or one of them redrawn on its own (a picture
   * that finished loading redraws only itself; this view's recording keeps
   * pointing at it and is not made again).
   */
  internal val contentVersion: Int
    get() = (recorder?.version ?: 0) + descendantChanges

  private var descendantChanges = 0

  override fun onDescendantInvalidated(child: View, target: View) {
    // The glass sharing a copy of this page checks this before each frame,
    // and this redraw is such a frame.
    descendantChanges++
    super.onDescendantInvalidated(child, target)
  }

  /**
   * True for a page that stays where it is and rarely changes (the app's
   * wallpaper). Glass in the same window that blurs it then shares one
   * blurred copy of it (see [SharedBackdrop]), made again only when
   * something inside draws differently ([contentVersion]), instead of each
   * surface blurring it on every frame. Nothing inside should animate on and
   * on: every animated frame would make the whole copy again.
   */
  internal var still = false

  override fun dispatchDraw(canvas: Canvas) {
    val recorder = recorder
    if (recorder == null || !canvas.isHardwareAccelerated || width <= 0 || height <= 0) {
      super.dispatchDraw(canvas)
      return
    }
    val recording = recorder.begin(width, height)
    try {
      super.dispatchDraw(recording)
    } finally {
      recorder.end()
    }
    recorder.drawInto(canvas)
  }

  // React Native sizes and places this view and its children; Android's own
  // layout pass must not move them.
  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    setMeasuredDimension(
      MeasureSpec.getSize(widthMeasureSpec),
      MeasureSpec.getSize(heightMeasureSpec)
    )
  }

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = Unit
}

@RequiresApi(Build.VERSION_CODES.S)
internal class TargetRecorder {
  val node = RenderNode("LiquidGlassTarget")
  var recorded = false
    private set
  var version = 0
    private set

  /** Starts recording; draw the children into the canvas this returns, then call [end]. */
  fun begin(width: Int, height: Int): Canvas {
    node.setPosition(0, 0, width, height)
    return node.beginRecording()
  }

  fun end() {
    node.endRecording()
    recorded = true
    version++
  }

  /** Puts the recording on screen, exactly where the children would have drawn. */
  fun drawInto(canvas: Canvas) {
    canvas.drawRenderNode(node)
  }
}
