package expo.modules.homewidgets

import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.drawable.Icon
import android.os.Build
import android.widget.RemoteViews
import kotlin.math.roundToInt

/**
 * Colours a widget. When the app follows the phone's theme, Android 12+ is
 * given both the light and the dark colour for every view, so the widget
 * changes with the phone by itself. Otherwise one theme is painted.
 */
internal class Painter(context: Context, snapshot: Snapshot?) {
  private val light = snapshot?.light ?: Palette.LIGHT
  private val dark = snapshot?.dark ?: Palette.DARK
  private val mode = snapshot?.themeMode ?: "system"
  private val both = mode == "system" && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
  private val one: Palette = when (mode) {
    "dark" -> dark
    "light" -> light
    else -> {
      val night = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
      if (night == Configuration.UI_MODE_NIGHT_YES) dark else light
    }
  }

  private val glass = snapshot?.glass
  /** A glass widget: see-through, with a bright rim. */
  val isGlass: Boolean = glass != null
  /** How solid (0–1) each see-through part is; 1 on ordinary widgets. */
  val bgAlpha: Float = glass?.bg ?: 1f
  val surfaceAlpha: Float = glass?.surface ?: 1f
  val trackAlpha: Float = glass?.track ?: 1f

  fun text(views: RemoteViews, viewId: Int, pick: (Palette) -> Int) {
    if (both && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      views.setColorInt(viewId, "setTextColor", pick(light), pick(dark))
    } else {
      views.setTextColor(viewId, pick(one))
    }
  }

  /** Recolours a white shape or icon (an ImageView). */
  fun tint(views: RemoteViews, viewId: Int, pick: (Palette) -> Int) {
    if (both && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      views.setColorInt(viewId, "setColorFilter", pick(light), pick(dark))
    } else {
      views.setInt(viewId, "setColorFilter", pick(one))
    }
  }

  /**
   * Recolours a white shape and sets how solid it is. The colour filter
   * replaces the white entirely, so the see-through part has to be the
   * image's own alpha. Always set: list rows are reused.
   */
  fun fill(views: RemoteViews, viewId: Int, alpha: Float, pick: (Palette) -> Int) {
    tint(views, viewId, pick)
    views.setInt(viewId, "setImageAlpha", (alpha.coerceIn(0f, 1f) * 255).roundToInt())
  }

  fun image(views: RemoteViews, viewId: Int, draw: (Palette) -> Bitmap) {
    if (both && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      views.setIcon(
        viewId,
        "setImageIcon",
        Icon.createWithBitmap(draw(light)),
        Icon.createWithBitmap(draw(dark)),
      )
    } else {
      views.setImageViewBitmap(viewId, draw(one))
    }
  }
}

/** The same colour, `alpha` (0–1) solid. */
internal fun withAlpha(color: Int, alpha: Float): Int =
  (color and 0x00FFFFFF) or ((alpha.coerceIn(0f, 1f) * 255).roundToInt() shl 24)

/** The budget ring: a grey track with the used part drawn over it from the top. */
internal fun drawRing(context: Context, fraction: Float, color: Int, track: Int): Bitmap {
  val density = context.resources.displayMetrics.density
  val size = (80 * density).toInt().coerceAtLeast(1)
  val stroke = 8 * density
  val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
  val canvas = Canvas(bitmap)
  val bounds = RectF(stroke / 2, stroke / 2, size - stroke / 2, size - stroke / 2)
  val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    strokeWidth = stroke
    strokeCap = Paint.Cap.ROUND
  }
  paint.color = track
  canvas.drawOval(bounds, paint)
  val used = fraction.coerceIn(0f, 1f)
  if (used > 0f) {
    paint.color = color
    if (used >= 1f) canvas.drawOval(bounds, paint)
    // A sliver stays visible as a dot rather than vanishing.
    else canvas.drawArc(bounds, -90f, (360f * used).coerceAtLeast(1f), false, paint)
  }
  return bitmap
}

/**
 * The rim of a glass widget, `widthDp` × `heightDp`: a soft light across the
 * top, and an outline that shines at the top-left and bottom-right corners and
 * fades to a faint line along the middle of each side, like light catching
 * the edge of a glass tile. White on transparent, laid over the background.
 */
internal fun drawGlassRim(context: Context, widthDp: Int, heightDp: Int): Bitmap {
  // At most 2 pixels per dp: sharp enough for a hairline, and small enough to
  // send to the home screen on every update.
  val scale = context.resources.displayMetrics.density.coerceAtMost(2f)
  val width = (widthDp * scale).roundToInt().coerceAtLeast(1)
  val height = (heightDp * scale).roundToInt().coerceAtLeast(1)
  val radius = context.resources.getDimension(R.dimen.hw_radius) /
    context.resources.displayMetrics.density * scale
  val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
  val canvas = Canvas(bitmap)
  val w = width.toFloat()
  val h = height.toFloat()

  // The light across the top (as the old hw_edge drawable had).
  val sheen = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    shader = LinearGradient(
      0f, 0f, 0f, h,
      intArrayOf(withAlpha(WHITE, 0.14f), withAlpha(WHITE, 0f), withAlpha(WHITE, 0f)),
      floatArrayOf(0f, 0.35f, 1f),
      Shader.TileMode.CLAMP,
    )
  }
  canvas.drawRoundRect(RectF(0f, 0f, w, h), radius, radius, sheen)

  // The outline, brightest where the light hits the corners.
  val stroke = 1.5f * scale
  val rim = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    strokeWidth = stroke
    shader = LinearGradient(
      0f, 0f, w, h,
      intArrayOf(
        withAlpha(WHITE, 0.90f),
        withAlpha(WHITE, 0.25f),
        withAlpha(WHITE, 0.07f),
        withAlpha(WHITE, 0.07f),
        withAlpha(WHITE, 0.25f),
        withAlpha(WHITE, 0.75f),
      ),
      floatArrayOf(0f, 0.18f, 0.40f, 0.60f, 0.82f, 1f),
      Shader.TileMode.CLAMP,
    )
  }
  val inset = stroke / 2
  val edge = (radius - inset).coerceAtLeast(0f)
  canvas.drawRoundRect(RectF(inset, inset, w - inset, h - inset), edge, edge, rim)
  return bitmap
}

private const val WHITE = 0xFFFFFFFF.toInt()
