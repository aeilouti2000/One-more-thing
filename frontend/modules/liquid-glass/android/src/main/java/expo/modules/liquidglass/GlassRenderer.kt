package expo.modules.liquidglass

import android.graphics.BlendMode
import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorMatrixColorFilter
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.RuntimeShader
import android.graphics.Shader
import android.os.Build
import android.util.Log
import android.view.Choreographer
import android.view.View
import android.view.ViewTreeObserver
import androidx.annotation.RequiresApi
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * Draws one glass surface (Android 13+). All sizes here are in pixels.
 *
 * Back to front, the same order as the Backdrop library this follows:
 *  1. a soft shadow outside the shape;
 *  2. inside the shape: the page behind (more saturated, blurred, then bent
 *     near the edge by the lens shader) and the tint;
 *  3. a thin light on the rim;
 *  4. a soft shadow just inside the top edge.
 *
 * The page behind comes from a [LiquidGlassTargetView]'s display list, drawn
 * again here and moved so it lines up with the real page. Nothing is copied to
 * a bitmap, so it is live and sharp, and the work stays on the GPU.
 *
 * A surface with no page to show (no target given, or it sits inside its
 * target) draws the rest: shadows, tint and rim over whatever is under it.
 *
 * A surface has a resting look and, optionally, a pressed look. Moving from
 * one to the other is animated here, on the UI thread, so nothing has to send
 * numbers every frame.
 */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
internal class GlassRenderer(private val view: LiquidGlassView) :
  ViewTreeObserver.OnPreDrawListener,
  Choreographer.FrameCallback {

  // Set by the view from its props. Each setter notes what has to be rebuilt,
  // so a prop that only changes the tint does not redo the blur.
  var targetTag: Int? = null
    set(value) {
      if (field != value) {
        field = value
        target = null
        rejectedTags.clear()
        backdropDirty = true
      }
    }

  /**
   * A second page, shown when this surface turns out to sit inside
   * [targetTag]'s page: a button that is part of the page shows the page's
   * background instead (a target that holds only the background).
   */
  var fallbackTargetTag: Int? = null
    set(value) {
      if (field != value) {
        field = value
        target = null
        rejectedTags.clear()
        backdropDirty = true
      }
    }
  var cornerRadius = 0f
    set(value) {
      if (field != value) {
        field = value
        shapeDirty = true
        effectDirty = true
        innerShadowDirty = true
      }
    }
  var saturation = 1.5f
    set(value) {
      if (field != value) {
        field = value
        effectDirty = true
      }
    }
  var dispersion = 0f
    set(value) {
      if (field != value) {
        field = value
        effectDirty = true
      }
    }
  var tintColor = Color.TRANSPARENT

  /**
   * While the surface shows [fallbackTargetTag]'s page (a button that is part
   * of the page, showing only its background): the dark shade to use instead
   * of the usual one (NaN: the usual one), and a colour laid over the tint, to
   * stand in for the see-through card the button sits on.
   */
  var fallbackShadeOpacity = Float.NaN
  var fallbackTintColor = Color.TRANSPARENT

  /**
   * The tint colours the page behind like coloured glass (white stays the
   * tint's colour, dark things get darker) instead of covering it.
   */
  var tintMultiply = false

  /** The rim light equally bright all the way round, instead of coming from one side. */
  var highlightEven = false

  /** How wide the rim light is, in dp. */
  var highlightWidthDp = HIGHLIGHT_WIDTH_DP
    set(value) {
      val width = value.coerceAtLeast(0.1f)
      if (width == field) return
      field = width
      highlightPaint.maskFilter = BlurMaskFilter(width * density / 2f, BlurMaskFilter.Blur.NORMAL)
    }

  /** Where the look is heading: 0 resting, 1 pressed. */
  var morphTarget = 0f
    set(value) {
      val next = value.coerceIn(0f, 1f)
      if (field != next) {
        field = next
        if (morphAnimated && view.isAttachedToWindow) startMorph() else jumpMorph()
      }
    }
  var morphAnimated = true

  /** Where the look is now. */
  private var morph = 0f

  private val rest = FloatArray(LOOK_SIZE).also { it[TINT_OPACITY] = 1f }
  /** NaN: the same as resting. */
  private val pressed = FloatArray(LOOK_SIZE) { Float.NaN }

  fun setRest(index: Int, value: Float) {
    if (rest[index] == value) return
    rest[index] = value
    lookChanged(index)
  }

  fun setPressed(index: Int, value: Float) {
    if (pressed[index] == value) return
    pressed[index] = value
    lookChanged(index)
  }

  private fun lookChanged(index: Int) {
    when (index) {
      BLUR, REFRACTION_HEIGHT, REFRACTION_AMOUNT -> effectDirty = true
      INNER_SHADOW_RADIUS, INNER_SHADOW_OPACITY -> innerShadowDirty = true
    }
  }

  /** A look value right now, between resting and pressed. */
  private fun now(index: Int): Float {
    val from = rest[index]
    val to = pressed[index]
    return if (morph <= 0f || to.isNaN()) from else from + (to - from) * morph
  }

  private val density = view.resources.displayMetrics.density

  /** The page behind, with the glass effects on it. Sized like the surface plus [padding] on each side. */
  private val backdropNode = RenderNode("LiquidGlassBackdrop")
  private val innerShadowNode = RenderNode("LiquidGlassInnerShadow").apply {
    // Its own layer always, so erasing inside it can never erase the page.
    setUseCompositingLayer(true, null)
  }

  private val shapePath = Path()
  private var shapeRadius = 0f

  private val glassToScreen = Matrix()
  private val screenToGlass = Matrix()
  private val targetToScreen = Matrix()
  private val backdropMatrix = Matrix()
  private val matrixValues = FloatArray(9)
  private val lastMatrixValues = FloatArray(9)

  private var target: LiquidGlassTargetView? = null
  /** [target] is the fallback page. */
  private var onFallback = false
  /** Targets this surface turned out to be inside. Not looked up again while it stays attached. */
  private val rejectedTags = HashSet<Int>(2)
  private var lastContent: RenderNode? = null
  private var padding = 0
  private var ready = false
  private var listening = false
  private var shapeDirty = true
  private var effectDirty = true
  private var backdropDirty = true
  private var innerShadowDirty = true
  private var lastInnerShadowBlur = -1f

  private var morphVelocity = 0f
  private var morphFrameNanos = 0L
  private var morphing = false

  private var refraction: RuntimeShader? = null
  private var refractionWithDispersion: RuntimeShader? = null
  private var highlight: RuntimeShader? = null
  private var shadersFailed = false
  private val radii = FloatArray(4)

  private val shadowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    maskFilter = BlurMaskFilter(SHADOW_RADIUS_DP * density, BlurMaskFilter.Blur.NORMAL)
  }
  private val highlightPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    color = Color.WHITE
    blendMode = BlendMode.PLUS
    maskFilter = BlurMaskFilter(HIGHLIGHT_WIDTH_DP * density / 2f, BlurMaskFilter.Blur.NORMAL)
  }
  private val innerShadowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = Color.argb((INNER_SHADOW_ALPHA * 255).roundToInt(), 0, 0, 0)
  }
  private val erasePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    blendMode = BlendMode.CLEAR
  }

  fun attach() {
    if (!listening) {
      view.viewTreeObserver.addOnPreDrawListener(this)
      listening = true
    }
    target = null
    // It may have been moved out of the page it was inside.
    rejectedTags.clear()
    shapeDirty = true
    effectDirty = true
    backdropDirty = true
    innerShadowDirty = true
    // Nothing was on screen to animate from.
    jumpMorph()
  }

  fun detach() {
    if (listening) {
      view.viewTreeObserver.removeOnPreDrawListener(this)
      listening = false
    }
    stopMorph()
    target = null
    lastContent = null
    ready = false
    backdropNode.discardDisplayList()
    innerShadowNode.discardDisplayList()
  }

  fun sizeChanged() {
    shapeDirty = true
    effectDirty = true
    backdropDirty = true
    innerShadowDirty = true
  }

  /** Called once after a batch of props: draw again with the new values. */
  fun propsChanged() {
    view.invalidate()
  }

  // The move between the resting and the pressed look: a spring with no
  // bounce, stepped once per screen frame.

  private fun startMorph() {
    if (morphing) return
    morphing = true
    morphFrameNanos = 0L
    Choreographer.getInstance().postFrameCallback(this)
  }

  private fun stopMorph() {
    if (morphing) Choreographer.getInstance().removeFrameCallback(this)
    morphing = false
    morphVelocity = 0f
  }

  private fun jumpMorph() {
    stopMorph()
    applyMorph(morphTarget)
  }

  private fun applyMorph(value: Float) {
    val next = value.coerceIn(0f, 1f)
    if (next == morph) return
    morph = next
    effectDirty = true
    innerShadowDirty = true
    view.invalidate()
  }

  override fun doFrame(frameTimeNanos: Long) {
    if (!morphing) return
    val seconds =
      if (morphFrameNanos == 0L) {
        FIRST_FRAME_SECONDS
      } else {
        ((frameTimeNanos - morphFrameNanos) / 1_000_000_000f).coerceIn(0f, MAX_FRAME_SECONDS)
      }
    morphFrameNanos = frameTimeNanos

    // Exact step of a critically damped spring.
    val offset = morph - morphTarget
    val rate = morphVelocity + MORPH_SPEED * offset
    val decay = exp(-MORPH_SPEED * seconds)
    val next = morphTarget + (offset + rate * seconds) * decay
    morphVelocity = (rate - MORPH_SPEED * (offset + rate * seconds)) * decay

    if (abs(next - morphTarget) < 0.002f && abs(morphVelocity) < 0.05f) {
      morphing = false
      morphVelocity = 0f
      applyMorph(morphTarget)
    } else {
      applyMorph(next)
      Choreographer.getInstance().postFrameCallback(this)
    }
  }

  /**
   * Runs before every frame the window draws. The surface may have moved (a
   * parent slid it) or the page may have changed without this view being
   * redrawn, so the backdrop is lined up again here.
   */
  override fun onPreDraw(): Boolean {
    update()
    return true
  }

  fun draw(canvas: Canvas) {
    val width = view.width.toFloat()
    val height = view.height.toFloat()
    if (width <= 0f || height <= 0f) return
    val hardware = canvas.isHardwareAccelerated
    val hasBackdrop = update() && hardware
    if (shapeDirty) rebuildShape()

    val shadowOpacity = now(SHADOW_OPACITY)
    if (shadowOpacity > MIN_OPACITY) {
      val save = canvas.save()
      canvas.clipOutPath(shapePath)
      canvas.translate(0f, SHADOW_OFFSET_Y_DP * density)
      shadowPaint.color = Color.argb((SHADOW_ALPHA * shadowOpacity * 255).roundToInt(), 0, 0, 0)
      canvas.drawPath(shapePath, shadowPaint)
      canvas.restoreToCount(save)
    }

    val body = canvas.save()
    canvas.clipPath(shapePath)
    if (hasBackdrop) canvas.drawRenderNode(backdropNode)
    val tintAlpha = (Color.alpha(tintColor) * now(TINT_OPACITY)).roundToInt().coerceIn(0, 255)
    if (tintAlpha > 0) {
      val tint =
        Color.argb(tintAlpha, Color.red(tintColor), Color.green(tintColor), Color.blue(tintColor))
      if (tintMultiply) canvas.drawColor(tint, BlendMode.MULTIPLY) else canvas.drawColor(tint)
    }
    val fallbackLook = hasBackdrop && onFallback
    if (fallbackLook && Color.alpha(fallbackTintColor) > 0) canvas.drawColor(fallbackTintColor)
    val shadeOpacity =
      if (fallbackLook && !fallbackShadeOpacity.isNaN()) fallbackShadeOpacity else now(SHADE_OPACITY)
    if (shadeOpacity > MIN_OPACITY) {
      canvas.drawColor(Color.argb((shadeOpacity * 255).roundToInt().coerceIn(0, 255), 0, 0, 0))
    }
    canvas.restoreToCount(body)

    // The rim light: a thin stroke along the edge, added to what is under it.
    // Lit from one side it fades out where the edge turns away from the
    // light; even, it is the same brightness all the way round.
    val rim = highlight
    val highlightOpacity = now(HIGHLIGHT_OPACITY)
    if (highlightOpacity > MIN_OPACITY && (highlightEven || rim != null)) {
      val save = canvas.save()
      canvas.clipPath(shapePath)
      val strength: Float
      if (highlightEven || rim == null) {
        highlightPaint.shader = null
        strength = HIGHLIGHT_EVEN_ALPHA
      } else {
        setRadii(shapeRadius)
        rim.setFloatUniform("size", width, height)
        rim.setFloatUniform("cornerRadii", radii)
        rim.setColorUniform("color", Color.WHITE)
        rim.setFloatUniform("angle", (HIGHLIGHT_ANGLE_DEGREES * PI / 180.0).toFloat())
        rim.setFloatUniform("falloff", 1f)
        highlightPaint.shader = rim
        strength = HIGHLIGHT_ALPHA
      }
      highlightPaint.strokeWidth =
        ceil(min(highlightWidthDp * density, min(width, height) / 2f)) * 2f
      highlightPaint.alpha = (strength * highlightOpacity * 255).roundToInt().coerceIn(0, 255)
      canvas.drawPath(shapePath, highlightPaint)
      canvas.restoreToCount(save)
    }

    if (
      hardware &&
        innerShadowNode.hasDisplayList() &&
        now(INNER_SHADOW_OPACITY) > MIN_OPACITY &&
        now(INNER_SHADOW_RADIUS) >= 0.5f
    ) {
      val save = canvas.save()
      canvas.clipPath(shapePath)
      canvas.drawRenderNode(innerShadowNode)
      canvas.restoreToCount(save)
    }
  }

  /** Brings everything up to date. True when there is a page to show behind the glass. */
  private fun update(): Boolean {
    val width = view.width
    val height = view.height
    if (width <= 0 || height <= 0 || !view.isAttachedToWindow) return false

    // The shape and the inner shadow need no page behind them.
    if (shapeDirty) rebuildShape()
    // Android throws away every recording when the app goes to the background
    // (see [recordingLost]), so a missing one is recorded again too.
    if (innerShadowDirty || recordingLost(innerShadowNode)) {
      recordInnerShadow(width, height)
      innerShadowDirty = false
    }

    val target = resolveTarget()
    val content = target?.contentNode as? RenderNode
    if (target == null || content == null) {
      setReady(false)
      return false
    }

    ensureShaders()
    if (effectDirty) {
      rebuildEffect(width.toFloat(), height.toFloat())
      effectDirty = false
      backdropDirty = true
    }

    // Where each point of this surface is on the page: through the screen and
    // back, so slides, scales and scrolling parents are all counted.
    glassToScreen.reset()
    view.transformMatrixToGlobal(glassToScreen)
    targetToScreen.reset()
    target.transformMatrixToGlobal(targetToScreen)
    if (!glassToScreen.invert(screenToGlass)) return ready
    backdropMatrix.setConcat(screenToGlass, targetToScreen)
    backdropMatrix.getValues(matrixValues)

    if (
      backdropDirty ||
        recordingLost(backdropNode) ||
        content !== lastContent ||
        !matrixValues.contentEquals(lastMatrixValues)
    ) {
      recordBackdrop(content, width, height)
      matrixValues.copyInto(lastMatrixValues)
      lastContent = content
      backdropDirty = false
    }
    setReady(true)
    return true
  }

  /**
   * True when a recording here was thrown away. When the app's window is
   * stopped (Home, another app, screen off) Android frees its graphics memory
   * and empties every RenderNode in the window, these included. Views draw
   * themselves again when the app comes back, but these nodes are recorded only
   * when something here changes: without this check the glass would show
   * nothing behind it, only its tint and rim, until then. (A node not recorded
   * yet is caught by its dirty flag; an inner shadow too small to draw records
   * nothing, so it has nothing to lose.)
   */
  private fun recordingLost(node: RenderNode): Boolean =
    !node.hasDisplayList() && (node !== innerShadowNode || now(INNER_SHADOW_RADIUS) >= 0.5f)

  private fun setReady(next: Boolean) {
    if (ready == next) return
    ready = next
    // The view's own drawing commands include or leave out the backdrop.
    view.invalidate()
  }

  /** The page to show: [targetTag]'s, or [fallbackTargetTag]'s when this surface is inside the first. */
  private fun resolveTarget(): LiquidGlassTargetView? {
    val primary = pick(targetTag)
    val found = primary ?: pick(fallbackTargetTag)
    if (found !== target) {
      target = found
      backdropDirty = true
    }
    val fallback = primary == null && found != null
    if (fallback != onFallback) {
      onFallback = fallback
      view.invalidate()
    }
    return found
  }

  /** The target with this tag, if it is on screen and this surface is not inside it. */
  private fun pick(tag: Int?): LiquidGlassTargetView? {
    if (tag == null || tag in rejectedTags) return null
    val current = target
    if (current != null && current.id == tag && current.isAttachedToWindow) return current

    val found = try {
      view.appContext.findView<View>(tag) as? LiquidGlassTargetView
    } catch (_: Throwable) {
      null
    }
    if (found == null || !found.isAttachedToWindow) return null
    // A surface inside its own target would have to draw itself: Android
    // crashes on that, so that target is never used.
    if (isInside(found)) {
      rejectedTags.add(tag)
      return null
    }
    return found
  }

  private fun isInside(ancestor: View): Boolean {
    var parent = view.parent
    while (parent != null) {
      if (parent === ancestor) return true
      parent = parent.parent
    }
    return false
  }

  private fun rebuildShape() {
    val width = view.width.toFloat()
    val height = view.height.toFloat()
    shapeRadius = max(0f, min(cornerRadius, min(width, height) / 2f))
    shapePath.rewind()
    shapePath.addRoundRect(0f, 0f, width, height, shapeRadius, shapeRadius, Path.Direction.CW)
    shapeDirty = false
  }

  private fun setRadii(radius: Float) {
    radii[0] = radius
    radii[1] = radius
    radii[2] = radius
    radii[3] = radius
  }

  /**
   * Saturation, then blur, then the lens, chained into one GPU effect. With a
   * blur the backdrop is recorded a little larger than the surface, so the
   * blur has real page beyond the edge to work with.
   */
  private fun rebuildEffect(width: Float, height: Float) {
    val blurRadius = now(BLUR)
    val refractionHeight = now(REFRACTION_HEIGHT)
    val refractionAmount = now(REFRACTION_AMOUNT)
    val lensShader =
      if (refractionHeight > 0.01f && refractionAmount > 0.01f) {
        if (dispersion > 0f) refractionWithDispersion else refraction
      } else {
        null
      }

    var effect: RenderEffect? = null
    var pad = 0f
    if (saturation != 1f) {
      effect = RenderEffect.createColorFilterEffect(ColorMatrixColorFilter(saturationMatrix(saturation)))
    }
    if (blurRadius > 0.01f) {
      if (effect != null) {
        pad = blurRadius
        effect = RenderEffect.createBlurEffect(blurRadius, blurRadius, effect, Shader.TileMode.CLAMP)
      } else {
        effect = RenderEffect.createBlurEffect(blurRadius, blurRadius, Shader.TileMode.CLAMP)
      }
    }
    if (lensShader != null && pad > 0f) pad = max(pad - refractionHeight, 0f)
    val nextPadding = ceil(pad).toInt()

    if (lensShader != null) {
      setRadii(shapeRadius)
      lensShader.setFloatUniform("size", width, height)
      lensShader.setFloatUniform("offset", -nextPadding.toFloat(), -nextPadding.toFloat())
      lensShader.setFloatUniform("cornerRadii", radii)
      lensShader.setFloatUniform("refractionHeight", refractionHeight)
      lensShader.setFloatUniform("refractionAmount", -refractionAmount)
      lensShader.setFloatUniform("depthEffect", 0f)
      if (dispersion > 0f) lensShader.setFloatUniform("chromaticAberration", dispersion)
      val lens = RenderEffect.createRuntimeShaderEffect(lensShader, "content")
      effect = if (effect != null) RenderEffect.createChainEffect(lens, effect) else lens
    }

    padding = nextPadding
    backdropNode.setRenderEffect(effect)
  }

  private fun recordBackdrop(content: RenderNode, width: Int, height: Int) {
    val pad = padding
    backdropNode.setPosition(-pad, -pad, width + pad, height + pad)
    val canvas = backdropNode.beginRecording()
    try {
      canvas.translate(pad.toFloat(), pad.toFloat())
      canvas.concat(backdropMatrix)
      canvas.drawRenderNode(content)
    } finally {
      backdropNode.endRecording()
    }
  }

  /**
   * The shape filled dark, with the same shape moved down erased from it: what
   * is left is a band along the top edge, which the blur softens.
   */
  private fun recordInnerShadow(width: Int, height: Int) {
    val radius = now(INNER_SHADOW_RADIUS)
    if (radius != lastInnerShadowBlur) {
      innerShadowNode.setRenderEffect(
        if (radius >= 0.5f) {
          RenderEffect.createBlurEffect(radius, radius, Shader.TileMode.DECAL)
        } else {
          null
        }
      )
      lastInnerShadowBlur = radius
    }
    innerShadowNode.setAlpha(now(INNER_SHADOW_OPACITY).coerceIn(0f, 1f))
    innerShadowNode.setPosition(0, 0, width, height)
    val canvas = innerShadowNode.beginRecording()
    try {
      if (radius >= 0.5f) {
        canvas.clipPath(shapePath)
        canvas.drawPath(shapePath, innerShadowPaint)
        canvas.translate(0f, radius)
        canvas.drawPath(shapePath, erasePaint)
      }
    } finally {
      innerShadowNode.endRecording()
    }
  }

  private fun ensureShaders() {
    if (shadersFailed || refraction != null) return
    try {
      refraction = RuntimeShader(GlassShaders.REFRACTION)
      refractionWithDispersion = RuntimeShader(GlassShaders.REFRACTION_WITH_DISPERSION)
      highlight = RuntimeShader(GlassShaders.HIGHLIGHT)
    } catch (error: Throwable) {
      // A phone whose GPU compiler refuses a shader keeps the blur and tint.
      shadersFailed = true
      refraction = null
      refractionWithDispersion = null
      highlight = null
      Log.w(TAG, "Glass shaders are unavailable; drawing without the lens.", error)
    }
  }

  private fun saturationMatrix(saturation: Float): FloatArray {
    val inverse = 1f - saturation
    val r = 0.213f * inverse
    val g = 0.715f * inverse
    val b = 0.072f * inverse
    return floatArrayOf(
      r + saturation, g, b, 0f, 0f,
      r, g + saturation, b, 0f, 0f,
      r, g, b + saturation, 0f, 0f,
      0f, 0f, 0f, 1f, 0f
    )
  }

  companion object {
    // The look values that can differ between resting and pressed.
    const val BLUR = 0
    const val REFRACTION_HEIGHT = 1
    const val REFRACTION_AMOUNT = 2
    const val TINT_OPACITY = 3
    const val SHADE_OPACITY = 4
    const val HIGHLIGHT_OPACITY = 5
    const val SHADOW_OPACITY = 6
    const val INNER_SHADOW_RADIUS = 7
    const val INNER_SHADOW_OPACITY = 8
    private const val LOOK_SIZE = 9

    private const val TAG = "LiquidGlass"
    private const val MIN_OPACITY = 0.003f

    /** The press spring of the bar this follows: stiffness 1000, no bounce. */
    private val MORPH_SPEED = sqrt(1000f)
    private const val FIRST_FRAME_SECONDS = 1f / 120f
    private const val MAX_FRAME_SECONDS = 0.05f

    // The Backdrop library's defaults.
    private const val SHADOW_RADIUS_DP = 24f
    private const val SHADOW_OFFSET_Y_DP = 4f
    private const val SHADOW_ALPHA = 0.1f
    private const val INNER_SHADOW_ALPHA = 0.15f
    private const val HIGHLIGHT_WIDTH_DP = 0.5f
    private const val HIGHLIGHT_ALPHA = 0.5f
    private const val HIGHLIGHT_ANGLE_DEGREES = 45.0
    private const val HIGHLIGHT_EVEN_ALPHA = 0.38f
  }
}
