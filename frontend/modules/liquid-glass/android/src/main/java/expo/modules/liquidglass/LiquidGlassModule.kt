package expo.modules.liquidglass

import android.app.ActivityManager
import android.content.Context
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Glass surfaces for Android: [LiquidGlassTargetView] wraps the page, and each
 * [LiquidGlassView] shows that page through itself, blurred and bent.
 */
class LiquidGlassModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("LiquidGlass")

    // The lens shader needs Android 13. Phones built as "low memory" keep the
    // cheaper blur the app already had.
    Constant("supported") {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
        false
      } else {
        val manager =
          appContext.reactContext?.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
        manager?.isLowRamDevice != true
      }
    }

    View(LiquidGlassTargetView::class) {
      Name("LiquidGlassTargetView")
      Prop("still") { view: LiquidGlassTargetView, value: Boolean? -> view.still = value ?: false }
    }

    View(LiquidGlassView::class) {
      Name("LiquidGlassView")

      Prop("targetTag") { view: LiquidGlassView, tag: Int? -> view.setTargetTag(tag) }
      Prop("fallbackTargetTag") { view: LiquidGlassView, tag: Int? -> view.setFallbackTargetTag(tag) }
      Prop("cornerRadius") { view: LiquidGlassView, value: Float? -> view.setCornerRadius(value ?: 0f) }
      Prop("saturation") { view: LiquidGlassView, value: Float? -> view.setSaturation(value ?: 1.5f) }
      Prop("dispersion") { view: LiquidGlassView, value: Float? -> view.setDispersion(value ?: 0f) }
      Prop("tintColor") { view: LiquidGlassView, color: Int? -> view.setTintColor(color ?: 0) }
      Prop("fallbackTintColor") { view: LiquidGlassView, color: Int? ->
        view.setFallbackTintColor(color ?: 0)
      }
      Prop("fallbackShadeOpacity") { view: LiquidGlassView, value: Float? ->
        view.setFallbackShadeOpacity(value)
      }

      // The resting look.
      Prop("blurRadius") { view: LiquidGlassView, value: Float? ->
        view.setLength(GlassRenderer.BLUR, value ?: 0f)
      }
      Prop("refractionHeight") { view: LiquidGlassView, value: Float? ->
        view.setLength(GlassRenderer.REFRACTION_HEIGHT, value ?: 0f)
      }
      Prop("refractionAmount") { view: LiquidGlassView, value: Float? ->
        view.setLength(GlassRenderer.REFRACTION_AMOUNT, value ?: 0f)
      }
      Prop("tintOpacity") { view: LiquidGlassView, value: Float? ->
        view.setOpacity(GlassRenderer.TINT_OPACITY, value ?: 1f)
      }
      Prop("shadeOpacity") { view: LiquidGlassView, value: Float? ->
        view.setOpacity(GlassRenderer.SHADE_OPACITY, value ?: 0f)
      }
      Prop("highlightOpacity") { view: LiquidGlassView, value: Float? ->
        view.setOpacity(GlassRenderer.HIGHLIGHT_OPACITY, value ?: 0f)
      }
      Prop("shadowOpacity") { view: LiquidGlassView, value: Float? ->
        view.setOpacity(GlassRenderer.SHADOW_OPACITY, value ?: 0f)
      }
      Prop("innerShadowRadius") { view: LiquidGlassView, value: Float? ->
        view.setLength(GlassRenderer.INNER_SHADOW_RADIUS, value ?: 0f)
      }
      Prop("innerShadowOpacity") { view: LiquidGlassView, value: Float? ->
        view.setOpacity(GlassRenderer.INNER_SHADOW_OPACITY, value ?: 0f)
      }

      // The pressed look. A prop left out stays as it is at rest.
      Prop("pressedBlurRadius") { view: LiquidGlassView, value: Float? ->
        view.setPressedLength(GlassRenderer.BLUR, value)
      }
      Prop("pressedRefractionHeight") { view: LiquidGlassView, value: Float? ->
        view.setPressedLength(GlassRenderer.REFRACTION_HEIGHT, value)
      }
      Prop("pressedRefractionAmount") { view: LiquidGlassView, value: Float? ->
        view.setPressedLength(GlassRenderer.REFRACTION_AMOUNT, value)
      }
      Prop("pressedTintOpacity") { view: LiquidGlassView, value: Float? ->
        view.setPressedOpacity(GlassRenderer.TINT_OPACITY, value)
      }
      Prop("pressedShadeOpacity") { view: LiquidGlassView, value: Float? ->
        view.setPressedOpacity(GlassRenderer.SHADE_OPACITY, value)
      }
      Prop("pressedHighlightOpacity") { view: LiquidGlassView, value: Float? ->
        view.setPressedOpacity(GlassRenderer.HIGHLIGHT_OPACITY, value)
      }
      Prop("pressedShadowOpacity") { view: LiquidGlassView, value: Float? ->
        view.setPressedOpacity(GlassRenderer.SHADOW_OPACITY, value)
      }
      Prop("pressedInnerShadowRadius") { view: LiquidGlassView, value: Float? ->
        view.setPressedLength(GlassRenderer.INNER_SHADOW_RADIUS, value)
      }
      Prop("pressedInnerShadowOpacity") { view: LiquidGlassView, value: Float? ->
        view.setPressedOpacity(GlassRenderer.INNER_SHADOW_OPACITY, value)
      }

      // Which look to show (0 resting, 1 pressed); the view animates the change itself.
      Prop("morphAnimated") { view: LiquidGlassView, value: Boolean? -> view.setMorphAnimated(value ?: true) }
      Prop("morph") { view: LiquidGlassView, value: Float? -> view.setMorph(value ?: 0f) }

      Prop("highlightEven") { view: LiquidGlassView, value: Boolean? ->
        view.setHighlightEven(value ?: false)
      }
      Prop("highlightWidth") { view: LiquidGlassView, value: Float? ->
        view.setHighlightWidth(value ?: 0.5f)
      }
      Prop("tintMultiply") { view: LiquidGlassView, value: Boolean? ->
        view.setTintMultiply(value ?: false)
      }

      OnViewDidUpdateProps { view: LiquidGlassView -> view.propsChanged() }
    }
  }
}
