package expo.modules.liquidglass

import android.graphics.Bitmap
import android.graphics.ColorMatrixColorFilter
import android.graphics.ColorSpace
import android.graphics.HardwareBufferRenderer
import android.graphics.Matrix
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.Shader
import android.hardware.HardwareBuffer
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.View
import android.view.ViewTreeObserver
import androidx.annotation.RequiresApi
import java.util.concurrent.Executor
import java.util.concurrent.Executors
import kotlin.math.ceil

/**
 * One blurred copy of a page, shared by the glass surfaces of another window
 * (a bottom sheet or a menu over the page) that show that page with the same
 * blur and colour strength.
 *
 * Without it each surface draws the whole page again and blurs it by itself,
 * on every frame it moves: a sheet with fifteen glass buttons did that fifteen
 * times a frame while it slid, and the phone dropped frames. With it the page
 * is drawn and blurred once, into a layer that covers the window, and each
 * surface only bends its own part of that layer. The page behind a sheet does
 * not move while the sheet slides, so the layer is kept from frame to frame:
 * nothing is drawn or blurred again until the page itself changes.
 *
 * The copy is made at half size. The blur takes away the detail that half size
 * loses (for blurs this strong the GPU shrinks the picture itself anyway), and
 * it needs a quarter of the memory. Copies of the same page with different
 * blurs (a sheet's panel and its buttons) share one half-size drawing of the
 * page ([PageCopy]), so the page is drawn once for all of them.
 *
 * On Android 14 and newer the copy is also drawn into a finished picture
 * ([snapshot]) each time it changes. A surface can read a finished picture
 * through its lens while it draws, so it needs no layer and no effect of its
 * own: a sheet sliding with fifteen glass buttons then costs fifteen plain
 * draws a frame instead of fifteen layers made and filtered again.
 *
 * Everything here runs on the UI thread.
 */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
internal class SharedBackdrop private constructor(
  private val root: View,
  private val target: LiquidGlassTargetView,
  private val saturation: Float,
  private val blurRadius: Float
) {
  /**
   * What the surfaces draw: the blurred page at [SCALE], laid out like the
   * window. Its own layer, so it is made once and then reused by every surface.
   */
  val node = RenderNode("LiquidGlassSharedBackdrop").apply {
    setUseCompositingLayer(true, null)
  }

  /** The shared page drawing, with this copy's colour boost and blur on it. Drawn only inside [node]. */
  private val page = RenderNode("LiquidGlassSharedPage")

  private val pageCopy = PageCopy.acquire(root, target)
  private var users = 0
  private var drawnVersion = -1

  /** Android 14+: draws [node] into finished pictures. */
  private val snapshots: Snapshots? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      Snapshots { root.invalidate() }
    } else {
      null
    }

  /**
   * The copy as a finished picture, or null: on Android 13, and until the
   * first one is ready (a moment after a sheet opens). Surfaces draw [node]
   * through their own lens effect meanwhile.
   */
  val snapshot: Bitmap?
    get() = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) snapshots?.bitmap else null

  init {
    page.setRenderEffect(effect())
  }

  fun matches(root: View, target: LiquidGlassTargetView, saturation: Float, blurRadius: Float) =
    this.root === root &&
      this.target === target &&
      this.saturation == saturation &&
      this.blurRadius == blurRadius

  /**
   * Brings the copy up to date. Cheap when nothing changed, so every surface
   * calls it before each frame. False when there is nothing to show yet.
   */
  fun prepare(): Boolean {
    if (!pageCopy.prepare()) return false
    val width = pageCopy.width
    val height = pageCopy.height

    // A new page drawing is drawn into this copy again. (Android also throws
    // away every recording when the app goes to the background, and these too
    // once nothing draws them: a missing one is made again.)
    var changed = false
    if (pageCopy.version != drawnVersion || !page.hasDisplayList()) {
      changed = true
      page.setPosition(0, 0, width, height)
      val canvas = page.beginRecording()
      try {
        canvas.drawRenderNode(pageCopy.node)
      } finally {
        page.endRecording()
      }
      drawnVersion = pageCopy.version
    }

    if (changed || !node.hasDisplayList()) {
      changed = true
      node.setPosition(0, 0, width, height)
      val canvas = node.beginRecording()
      try {
        canvas.drawRenderNode(page)
      } finally {
        node.endRecording()
      }
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      snapshots?.let { if (changed || it.bitmap == null) it.request(node, width, height) }
    }
    return true
  }

  /** The colour boost, then the blur: the order the surfaces use on their own. */
  private fun effect(): RenderEffect {
    // A blur is given as a radius, and the GPU turns it into a spread of
    // 0.57735 × radius + 0.5. At half size the spread must be half, which is
    // not quite half the radius.
    val spread = (BLUR_SCALE * blurRadius + 0.5f) * SCALE
    val radius = ((spread - 0.5f) / BLUR_SCALE).coerceAtLeast(0.1f)
    val boost =
      if (saturation != 1f) {
        RenderEffect.createColorFilterEffect(ColorMatrixColorFilter(saturationMatrix(saturation)))
      } else {
        null
      }
    return if (boost != null) {
      RenderEffect.createBlurEffect(radius, radius, boost, Shader.TileMode.CLAMP)
    } else {
      RenderEffect.createBlurEffect(radius, radius, Shader.TileMode.CLAMP)
    }
  }

  private fun dispose() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) snapshots?.dispose()
    node.discardDisplayList()
    page.discardDisplayList()
    PageCopy.release(pageCopy)
  }

  companion object {
    /** The size of the copy against the window. */
    const val SCALE = 0.5f
    private const val BLUR_SCALE = 0.57735f

    private val copies = ArrayList<SharedBackdrop>(2)

    /** The copy for these settings, made if there is none yet. Give it back with [release]. */
    fun acquire(
      root: View,
      target: LiquidGlassTargetView,
      saturation: Float,
      blurRadius: Float
    ): SharedBackdrop {
      val copy =
        copies.firstOrNull { it.matches(root, target, saturation, blurRadius) }
          ?: SharedBackdrop(root, target, saturation, blurRadius).also { copies.add(it) }
      copy.users++
      return copy
    }

    /** One surface stopped using [copy]; the last one to stop frees it. */
    fun release(copy: SharedBackdrop) {
      copy.users--
      if (copy.users <= 0) {
        copies.remove(copy)
        copy.dispose()
      }
    }
  }
}

/**
 * The page drawn at half size, laid out like the window ([root]) the glass is
 * in: one for each page and window, shared by every blurred copy of it.
 *
 * Its own layer, so it is drawn once and each copy only blurs that picture.
 */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
private class PageCopy(private val root: View, private val target: LiquidGlassTargetView) {
  val node = RenderNode("LiquidGlassPageCopy").apply {
    setUseCompositingLayer(true, null)
  }

  /** Goes up each time the page is drawn into [node] again. */
  var version = 0
    private set
  var width = 0
    private set
  var height = 0
    private set

  private var users = 0
  private var pageChanged = true
  private var lastContent: RenderNode? = null
  private var lastVersion = -1
  private val matrix = Matrix()
  private val values = FloatArray(9)
  private val lastValues = FloatArray(9)

  // The page lives in another window, which draws on its own. When it draws,
  // something in it may have changed, so the copy is made again: at once, then
  // at most every REFRESH_MS while the page keeps drawing (an animation behind
  // the sheet), so it cannot cost a full redraw on every frame.
  private var observer: ViewTreeObserver? = null
  private val handler = Handler(Looper.getMainLooper())
  private var refreshPosted = false
  private var lastRefresh = 0L
  private val refresh = Runnable {
    refreshPosted = false
    lastRefresh = SystemClock.uptimeMillis()
    pageChanged = true
    // This window draws again, and its surfaces ask for the new copy then.
    root.invalidate()
  }
  private val pageDrawn = ViewTreeObserver.OnDrawListener {
    if (!refreshPosted) {
      refreshPosted = true
      val wait = lastRefresh + REFRESH_MS - SystemClock.uptimeMillis()
      handler.postDelayed(refresh, wait.coerceAtLeast(0L))
    }
  }

  /** Draws the page again if it changed. False when there is nothing to draw yet. */
  fun prepare(): Boolean {
    val content = target.contentNode as? RenderNode ?: return false
    if (!target.isAttachedToWindow || root.width <= 0 || root.height <= 0) return false
    if (target.still) {
      // A still page (the wallpaper) changes only when it is recorded again;
      // its window draws on every scroll, which says nothing about it.
      unwatchPage()
      if (target.contentVersion != lastVersion) {
        pageChanged = true
        // This runs before the frame is drawn, and the changed part is drawn
        // (recorded) only in that frame: copy it again once it has been.
        if (!refreshPosted) {
          refreshPosted = true
          handler.postDelayed(refresh, STILL_SETTLE_MS)
        }
      }
    } else {
      watchPage()
    }

    val nextWidth = ceil(root.width * SharedBackdrop.SCALE).toInt()
    val nextHeight = ceil(root.height * SharedBackdrop.SCALE).toInt()
    // Where the page is in its window. Both windows cover the screen, as the
    // surfaces drawing the page themselves assume too.
    matrix.reset()
    target.transformMatrixToGlobal(matrix)
    matrix.getValues(values)

    if (
      pageChanged ||
        nextWidth != width ||
        nextHeight != height ||
        content !== lastContent ||
        !node.hasDisplayList() ||
        !values.contentEquals(lastValues)
    ) {
      width = nextWidth
      height = nextHeight
      node.setPosition(0, 0, width, height)
      val canvas = node.beginRecording()
      try {
        canvas.scale(SharedBackdrop.SCALE, SharedBackdrop.SCALE)
        canvas.concat(matrix)
        canvas.drawRenderNode(content)
      } finally {
        node.endRecording()
      }
      values.copyInto(lastValues)
      lastContent = content
      lastVersion = target.contentVersion
      pageChanged = false
      version++
    }
    return true
  }

  private fun watchPage() {
    val next = target.viewTreeObserver
    if (next === observer) return
    unwatchPage()
    observer = next
    try {
      next.addOnDrawListener(pageDrawn)
    } catch (error: Throwable) {
      Log.w(TAG, "Could not watch the page; the glass copy of it may lag behind.", error)
    }
  }

  private fun unwatchPage() {
    val current = observer ?: return
    observer = null
    try {
      if (current.isAlive) current.removeOnDrawListener(pageDrawn)
    } catch (_: Throwable) {
      // A window that is going away; its listeners go with it.
    }
  }

  private fun dispose() {
    unwatchPage()
    handler.removeCallbacks(refresh)
    refreshPosted = false
    node.discardDisplayList()
    lastContent = null
  }

  companion object {
    private const val REFRESH_MS = 150L
    /**
     * How long after a still page changed it is copied again. The handler
     * already runs after the frame that records the change; this is a margin
     * of a few frames for a picture that settles over more than one.
     */
    private const val STILL_SETTLE_MS = 50L
    private const val TAG = "LiquidGlass"

    private val pages = ArrayList<PageCopy>(1)

    fun acquire(root: View, target: LiquidGlassTargetView): PageCopy {
      val page =
        pages.firstOrNull { it.root === root && it.target === target }
          ?: PageCopy(root, target).also { pages.add(it) }
      page.users++
      return page
    }

    fun release(page: PageCopy) {
      page.users--
      if (page.users <= 0) {
        pages.remove(page)
        page.dispose()
      }
    }
  }
}

/**
 * Draws a copy into finished pictures (Android 14+), with the GPU, off the UI
 * thread. There are two buffers: one being shown while the next is drawn into
 * the other, so a picture in use is never drawn over.
 */
@RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
private class Snapshots(private val onReady: () -> Unit) {
  private val buffers = arrayOfNulls<HardwareBuffer>(2)
  private val renderers = arrayOfNulls<HardwareBufferRenderer>(2)
  private var next = 0
  private var width = 0
  private var height = 0
  private var root: RenderNode? = null
  private var busy = false
  /** A request made while one was drawing, kept whole (a new size must not be lost). */
  private var again: Triple<RenderNode, Int, Int>? = null
  private var disposed = false
  private var failed = false

  /** The latest finished picture. */
  var bitmap: Bitmap? = null
    private set

  /** Draws [root] into a new picture; one at a time, so a request while one is drawing waits for it. */
  fun request(root: RenderNode, width: Int, height: Int) {
    if (disposed || failed || width <= 0 || height <= 0) return
    if (busy) {
      again = Triple(root, width, height)
      return
    }
    try {
      if (width != this.width || height != this.height || root !== this.root) {
        release()
        for (index in 0..1) {
          val buffer = HardwareBuffer.create(width, height, HardwareBuffer.RGBA_8888, 1, USAGE)
          buffers[index] = buffer
          renderers[index] = HardwareBufferRenderer(buffer).apply { setContentRoot(root) }
        }
        this.width = width
        this.height = height
        this.root = root
        bitmap = null
        next = 0
      }
      val index = next
      val renderer = renderers[index] ?: return
      busy = true
      renderer.obtainRenderRequest().setColorSpace(SRGB).draw(WAITER) { result ->
        val fence = result.fence
        val done =
          try {
            result.status == HardwareBufferRenderer.RenderResult.SUCCESS && fence.awaitForever()
          } finally {
            fence.close()
          }
        MAIN.post { finished(index, done) }
      }
    } catch (error: Throwable) {
      // Surfaces keep drawing the copy through their own effect.
      busy = false
      failed = true
      bitmap = null
      release()
      Log.w(TAG, "Could not make a finished picture of the glass copy; using layers.", error)
    }
  }

  private fun finished(index: Int, done: Boolean) {
    busy = false
    if (disposed) {
      release()
      return
    }
    val buffer = buffers[index]
    if (done && buffer != null && !buffer.isClosed) {
      val picture = Bitmap.wrapHardwareBuffer(buffer, SRGB)
      if (picture != null) {
        bitmap = picture
        next = 1 - index
        onReady()
      }
    }
    again?.let { (nextRoot, nextWidth, nextHeight) ->
      again = null
      request(nextRoot, nextWidth, nextHeight)
    }
  }

  fun dispose() {
    disposed = true
    bitmap = null
    // A picture still being drawn lets go of its buffers when it is done.
    if (!busy) release()
  }

  // Pictures already handed out keep their own hold on their buffer.
  private fun release() {
    for (index in 0..1) {
      renderers[index]?.close()
      renderers[index] = null
      buffers[index]?.close()
      buffers[index] = null
    }
    width = 0
    height = 0
    root = null
  }

  companion object {
    private const val TAG = "LiquidGlass"
    private const val USAGE =
      HardwareBuffer.USAGE_GPU_SAMPLED_IMAGE or HardwareBuffer.USAGE_GPU_COLOR_OUTPUT
    private val SRGB: ColorSpace = ColorSpace.get(ColorSpace.Named.SRGB)
    private val MAIN = Handler(Looper.getMainLooper())

    /** Waits for the GPU to finish a picture, so the UI thread never does. */
    private val WAITER: Executor =
      Executors.newSingleThreadExecutor { task ->
        Thread(task, "LiquidGlassSnapshot").apply { isDaemon = true }
      }
  }
}
