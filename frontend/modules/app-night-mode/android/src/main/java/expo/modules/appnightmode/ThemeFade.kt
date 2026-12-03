package expo.modules.appnightmode

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Color
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.Choreographer
import android.view.PixelCopy
import android.view.View
import android.view.ViewGroup
import android.view.animation.PathInterpolator
import android.widget.ImageView

/**
 * The cross-fade between themes.
 *
 * Animating every colour would re-draw the whole app on every frame. Instead:
 * a picture of the window is laid over the app ([cover]), the theme changes
 * underneath it in one ordinary re-draw, and the picture fades out ([reveal])
 * on the GPU. The cost is one copy of the screen and one re-draw.
 *
 * PixelCopy takes the picture from what is really on screen, so glass effects
 * are in it. The status bar icons are drawn by the system, not the app, so
 * they are not in it and stay live on top.
 *
 * When the two themes are laid out differently (Glass has a shorter header and
 * an extra row), a cross-fade shows both pages at once, offset, with every row
 * doubled. Those switches fade *through* the new background instead: the
 * picture fades into a plain colour, then the colour fades away.
 *
 * All of this runs on the main thread.
 */
internal object ThemeFade {
  private const val FADE_MS = 280L
  /** Fade-through: old page out, then new page in. */
  private const val THROUGH_OUT_MS = 120L
  private const val THROUGH_IN_MS = 180L
  /** If the app never asks for the reveal (an error, a stalled page), the picture goes anyway. */
  private const val FALLBACK_MS = 1200L

  private val main = Handler(Looper.getMainLooper())
  // CSS ease-out: quick at first, settling gently.
  private val easeOut = PathInterpolator(0f, 0f, 0.58f, 1f)
  private val easeIn = PathInterpolator(0.42f, 0f, 1f, 1f)

  /** Counts pictures, so an old reveal or an old capture cannot act on a newer picture. */
  private var generation = 0
  private var current: ImageView? = null
  private var fallback: Runnable? = null

  /**
   * Covers the window with a picture of itself. [done] gets the picture's id,
   * or 0 when nothing was covered (the theme should then change at once).
   */
  fun cover(activity: Activity?, done: (Int) -> Unit) {
    if (activity == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return done(0)
    val window = activity.window
    val decor = window?.decorView as? ViewGroup ?: return done(0)
    val width = decor.width
    val height = decor.height
    if (width <= 0 || height <= 0 || !decor.isAttachedToWindow) return done(0)

    val id = ++generation
    val bitmap = try {
      Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    } catch (_: Throwable) {
      return failed(done)
    }
    try {
      PixelCopy.request(window, bitmap, { result ->
        // A newer pick started a newer picture while this one was taken.
        if (id != generation) return@request done(0)
        if (result != PixelCopy.SUCCESS || !decor.isAttachedToWindow) return@request failed(done)
        show(activity, decor, bitmap, id)
        done(id)
      }, main)
    } catch (_: Throwable) {
      failed(done)
    }
  }

  /**
   * No new picture: the theme changes at once. A picture from an earlier pick
   * that is still up can no longer be revealed by its id (the count moved on),
   * so it fades now instead of staying over the app.
   */
  private fun failed(done: (Int) -> Unit) {
    current?.let { view ->
      current = null
      fallback?.let { main.removeCallbacks(it) }
      fallback = null
      fadeOut(view, null)
    }
    done(0)
  }

  private fun show(activity: Activity, decor: ViewGroup, bitmap: Bitmap, id: Int) {
    val view = ImageView(activity).apply {
      setImageBitmap(bitmap)
      scaleType = ImageView.ScaleType.FIT_XY
      // Touches go through to the app; screen readers ignore the picture.
      isClickable = false
      isFocusable = false
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
      // Above anything the window raises, with no shadow.
      outlineProvider = null
      translationZ = 10_000f
    }
    decor.addView(view, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))

    // A picture still fading (a quick second pick) is inside the new one, so it can go now.
    current?.let { remove(it) }
    current = view

    fallback?.let { main.removeCallbacks(it) }
    // Fades this very picture, whatever happened to the count since.
    fallback = Runnable {
      if (current === view) {
        current = null
        fallback = null
        fadeOut(view, null)
      }
    }.also { main.postDelayed(it, FALLBACK_MS) }
  }

  /**
   * Fades the picture [id] out, on the next frame. Does nothing for an older
   * picture. With [through] (a "#RRGGBB" colour) it fades through that colour.
   */
  fun reveal(id: Int, through: String? = null) {
    if (id == 0 || id != generation) return
    val view = current ?: return
    current = null
    fallback?.let { main.removeCallbacks(it) }
    fallback = null
    fadeOut(view, through?.let { runCatching { Color.parseColor(it) }.getOrNull() })
  }

  private fun fadeOut(view: ImageView, color: Int?) {
    // One more frame, so the frame drawn with the new theme is on screen under the picture.
    Choreographer.getInstance().postFrameCallback {
      val parent = view.parent as? ViewGroup
      if (color == null || parent == null) {
        view.animate()
          .alpha(0f)
          .setDuration(FADE_MS)
          .setInterpolator(easeOut)
          .withEndAction { remove(view) }
          .start()
        return@postFrameCallback
      }
      // A plain colour just under the picture: it shows as the picture fades.
      val plain = View(view.context).apply {
        setBackgroundColor(color)
        isClickable = false
        isFocusable = false
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        outlineProvider = null
        translationZ = view.translationZ
      }
      parent.addView(plain, parent.indexOfChild(view), ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
      view.animate()
        .alpha(0f)
        .setDuration(THROUGH_OUT_MS)
        .setInterpolator(easeIn)
        .withEndAction {
          remove(view)
          plain.animate()
            .alpha(0f)
            .setDuration(THROUGH_IN_MS)
            .setInterpolator(easeOut)
            .withEndAction { remove(plain) }
            .start()
        }
        .start()
    }
  }

  private fun remove(view: View) {
    view.animate().cancel()
    (view.parent as? ViewGroup)?.removeView(view)
    (view as? ImageView)?.setImageDrawable(null)
  }
}
