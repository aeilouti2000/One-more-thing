package expo.modules.liquidglass

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Path
import android.os.Build
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * A glass surface: it shows the page behind it (a [LiquidGlassTargetView]),
 * blurred and bent near its edge like thick glass. It draws nothing of its
 * own on top; put text and icons above it as ordinary views.
 *
 * Sizes arrive in dp, like every React Native length, and are kept in pixels.
 * On Android 12 and older there is no lens shader: the surface is its tint.
 */
class LiquidGlassView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val density = resources.displayMetrics.density

  // In its own class so older phones never load the Android 13 graphics types.
  private val renderer: GlassRenderer? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) GlassRenderer(this) else null

  private var plainRadius = 0f
  private var plainTint = Color.TRANSPARENT
  private var plainTintOpacity = 1f
  private val plainPath = Path()

  init {
    // A view group draws nothing itself unless told to.
    setWillNotDraw(false)
  }

  fun setTargetTag(tag: Int?) {
    renderer?.targetTag = tag
  }

  /** The page shown instead when this surface sits inside `targetTag`'s page. */
  fun setFallbackTargetTag(tag: Int?) {
    renderer?.fallbackTargetTag = tag
  }

  fun setCornerRadius(dp: Float) {
    plainRadius = dp * density
    renderer?.cornerRadius = dp * density
  }

  fun setSaturation(value: Float) {
    renderer?.saturation = value
  }

  fun setDispersion(value: Float) {
    renderer?.dispersion = value.coerceIn(0f, 1f)
  }

  fun setFallbackShadeOpacity(value: Float?) {
    renderer?.fallbackShadeOpacity = value?.coerceIn(0f, 1f) ?: Float.NaN
  }

  fun setFallbackTintColor(color: Int) {
    renderer?.fallbackTintColor = color
  }

  fun setTintColor(color: Int) {
    plainTint = color
    renderer?.tintColor = color
  }

  /** A resting length (see the GlassRenderer look indexes), in dp. */
  fun setLength(index: Int, dp: Float) {
    renderer?.setRest(index, max(0f, dp) * density)
  }

  /** A resting see-through value, 0 to 1. */
  fun setOpacity(index: Int, value: Float) {
    val clamped = value.coerceIn(0f, 1f)
    if (index == GlassRenderer.TINT_OPACITY) plainTintOpacity = clamped
    renderer?.setRest(index, clamped)
  }

  /** The same for the pressed look. Null: the same as resting. */
  fun setPressedLength(index: Int, dp: Float?) {
    renderer?.setPressed(index, if (dp == null) Float.NaN else max(0f, dp) * density)
  }

  fun setPressedOpacity(index: Int, value: Float?) {
    renderer?.setPressed(index, value?.coerceIn(0f, 1f) ?: Float.NaN)
  }

  /** 0 for the resting look, 1 for the pressed one. The change is animated here. */
  fun setMorph(value: Float) {
    renderer?.morphTarget = value
  }

  fun setMorphAnimated(animated: Boolean) {
    renderer?.morphAnimated = animated
  }

  /** True: the rim light is the same all the way round. False: it comes from one side. */
  fun setHighlightEven(even: Boolean) {
    renderer?.highlightEven = even
  }

  /** How wide the rim light is, in dp. */
  fun setHighlightWidth(widthDp: Float) {
    renderer?.highlightWidthDp = widthDp
  }

  /** True: the tint colours the page behind like coloured glass instead of covering it. */
  fun setTintMultiply(multiply: Boolean) {
    renderer?.tintMultiply = multiply
  }

  /** Called once after a batch of props has been set. */
  fun propsChanged() {
    renderer?.propsChanged() ?: invalidate()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    renderer?.attach()
  }

  override fun onDetachedFromWindow() {
    renderer?.detach()
    super.onDetachedFromWindow()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    renderer?.sizeChanged()
  }

  override fun onDraw(canvas: Canvas) {
    val renderer = renderer
    if (renderer != null) {
      renderer.draw(canvas)
    } else {
      drawPlain(canvas)
    }
  }

  /** Android 12 and older: the tint alone, in the same shape. */
  private fun drawPlain(canvas: Canvas) {
    val alpha = (Color.alpha(plainTint) * plainTintOpacity).roundToInt().coerceIn(0, 255)
    if (alpha == 0 || width <= 0 || height <= 0) return
    val radius = max(0f, min(plainRadius, min(width, height) / 2f))
    plainPath.rewind()
    plainPath.addRoundRect(0f, 0f, width.toFloat(), height.toFloat(), radius, radius, Path.Direction.CW)
    val save = canvas.save()
    canvas.clipPath(plainPath)
    canvas.drawColor(Color.argb(alpha, Color.red(plainTint), Color.green(plainTint), Color.blue(plainTint)))
    canvas.restoreToCount(save)
  }

  // React Native sizes this view; it has no children to lay out.
  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    setMeasuredDimension(
      MeasureSpec.getSize(widthMeasureSpec),
      MeasureSpec.getSize(heightMeasureSpec)
    )
  }

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = Unit
}
