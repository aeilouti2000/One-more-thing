/*
 * The shaders below are adapted from Backdrop by Kyant
 * (https://github.com/Kyant0/AndroidLiquidGlass).
 *
 * Copyright 2025 Kyant
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

package expo.modules.liquidglass

/**
 * Shader programs (AGSL, Android 13+) for the glass surface. They run on the
 * GPU, once per pixel of the surface.
 */
internal object GlassShaders {

  /** Distance from a point to the edge of a rounded rectangle, and which way that edge faces. */
  private const val ROUNDED_RECT_SDF = """
float radiusAt(float2 centeredCoord, float4 radii) {
    if (centeredCoord.x >= 0.0) {
        if (centeredCoord.y <= 0.0) return radii.y;
        else return radii.z;
    } else {
        if (centeredCoord.y <= 0.0) return radii.x;
        else return radii.w;
    }
}

float sdRoundedRect(float2 coord, float2 halfSize, float radius) {
    float2 cornerCoord = abs(coord) - (halfSize - float2(radius));
    float outside = length(max(cornerCoord, 0.0)) - radius;
    float inside = min(max(cornerCoord.x, cornerCoord.y), 0.0);
    return outside + inside;
}

float2 gradSdRoundedRect(float2 coord, float2 halfSize, float radius) {
    float2 cornerCoord = abs(coord) - (halfSize - float2(radius));
    if (cornerCoord.x >= 0.0 || cornerCoord.y >= 0.0) {
        return sign(coord) * normalize(max(cornerCoord, 0.0));
    } else {
        float gradX = step(cornerCoord.y, cornerCoord.x);
        return sign(coord) * float2(gradX, 1.0 - gradX);
    }
}"""

  /**
   * The lens: near the edge of the shape the picture behind is read from a
   * shifted place, the way thick glass bends what is behind it. The middle is
   * left alone.
   */
  const val REFRACTION = """
uniform shader content;

uniform float2 size;
uniform float2 offset;
uniform float4 cornerRadii;
uniform float refractionHeight;
uniform float refractionAmount;
uniform float depthEffect;
$ROUNDED_RECT_SDF

float circleMap(float x) {
    return 1.0 - sqrt(1.0 - x * x);
}

half4 main(float2 coord) {
    float2 halfSize = size * 0.5;
    float2 centeredCoord = (coord + offset) - halfSize;
    float radius = radiusAt(centeredCoord, cornerRadii);

    float sd = sdRoundedRect(centeredCoord, halfSize, radius);
    if (-sd >= refractionHeight) {
        return content.eval(coord);
    }
    sd = min(sd, 0.0);

    float d = circleMap(1.0 - -sd / refractionHeight) * refractionAmount;
    float gradRadius = min(radius * 1.5, min(halfSize.x, halfSize.y));
    float2 grad = normalize(gradSdRoundedRect(centeredCoord, halfSize, gradRadius) + depthEffect * normalize(centeredCoord));

    float2 refractedCoord = coord + d * grad;
    return content.eval(refractedCoord);
}"""

  /**
   * The same lens, reading seven slightly shifted copies and keeping a
   * different colour from each: the rainbow fringe at the rim.
   */
  const val REFRACTION_WITH_DISPERSION = """
uniform shader content;

uniform float2 size;
uniform float2 offset;
uniform float4 cornerRadii;
uniform float refractionHeight;
uniform float refractionAmount;
uniform float depthEffect;
uniform float chromaticAberration;
$ROUNDED_RECT_SDF

float circleMap(float x) {
    return 1.0 - sqrt(1.0 - x * x);
}

half4 main(float2 coord) {
    float2 halfSize = size * 0.5;
    float2 centeredCoord = (coord + offset) - halfSize;
    float radius = radiusAt(centeredCoord, cornerRadii);

    float sd = sdRoundedRect(centeredCoord, halfSize, radius);
    if (-sd >= refractionHeight) {
        return content.eval(coord);
    }
    sd = min(sd, 0.0);

    float d = circleMap(1.0 - -sd / refractionHeight) * refractionAmount;
    float gradRadius = min(radius * 1.5, min(halfSize.x, halfSize.y));
    float2 grad = normalize(gradSdRoundedRect(centeredCoord, halfSize, gradRadius) + depthEffect * normalize(centeredCoord));

    float2 refractedCoord = coord + d * grad;
    float dispersionIntensity = chromaticAberration * ((centeredCoord.x * centeredCoord.y) / (halfSize.x * halfSize.y));
    float2 dispersedCoord = d * grad * dispersionIntensity;

    half4 color = half4(0.0);

    half4 red = content.eval(refractedCoord + dispersedCoord);
    color.r += red.r / 3.5;
    color.a += red.a / 7.0;

    half4 orange = content.eval(refractedCoord + dispersedCoord * (2.0 / 3.0));
    color.r += orange.r / 3.5;
    color.g += orange.g / 7.0;
    color.a += orange.a / 7.0;

    half4 yellow = content.eval(refractedCoord + dispersedCoord * (1.0 / 3.0));
    color.r += yellow.r / 3.5;
    color.g += yellow.g / 3.5;
    color.a += yellow.a / 7.0;

    half4 green = content.eval(refractedCoord);
    color.g += green.g / 3.5;
    color.a += green.a / 7.0;

    half4 cyan = content.eval(refractedCoord - dispersedCoord * (1.0 / 3.0));
    color.g += cyan.g / 3.5;
    color.b += cyan.b / 3.0;
    color.a += cyan.a / 7.0;

    half4 blue = content.eval(refractedCoord - dispersedCoord * (2.0 / 3.0));
    color.b += blue.b / 3.0;
    color.a += blue.a / 7.0;

    half4 purple = content.eval(refractedCoord - dispersedCoord);
    color.r += purple.r / 7.0;
    color.b += purple.b / 3.0;
    color.a += purple.a / 7.0;

    return color;
}"""

  /** erf, to within 1.5e-7 (Abramowitz and Stegun 7.1.26). */
  private const val ERF = """
float erfApprox(float x) {
    float s = sign(x);
    float a = abs(x);
    float t = 1.0 / (1.0 + 0.3275911 * a);
    float y = 1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-a * a);
    return s * y;
}"""

  /**
   * The soft shadow of a rounded rectangle (`size`, corner `radius`) blurred
   * by `sigma`, worked out for each pixel instead of drawn and blurred as a
   * picture of its own on every frame the glass moves. Each row of the shape
   * is a straight band, whose blur across is exact (erf); the rows are then
   * added up with the blur's weights, eight at a time, which is the blur down.
   */
  const val SHADOW = """
uniform float2 size;
uniform float radius;
uniform float sigma;
$ERF

// How much of the shape's row at height y (from the middle) covers x, blurred across.
float rowCover(float x, float y, float2 halfSize, float r) {
    float corner = max(abs(y) - (halfSize.y - r), 0.0);
    float halfWidth = halfSize.x - r + sqrt(max(r * r - corner * corner, 0.0));
    float scale = 1.0 / (sigma * 1.41421356);
    return 0.5 * (erfApprox((x + halfWidth) * scale) - erfApprox((x - halfWidth) * scale));
}

half4 main(float2 coord) {
    float2 halfSize = size * 0.5;
    float2 p = coord - halfSize;
    float r = min(radius, min(halfSize.x, halfSize.y));
    float low = max(-halfSize.y, p.y - 3.0 * sigma);
    float high = min(halfSize.y, p.y + 3.0 * sigma);
    if (high <= low) {
        return half4(0.0);
    }
    float stepSize = (high - low) / 8.0;
    float sum = 0.0;
    for (int i = 0; i < 8; i++) {
        float t = low + (float(i) + 0.5) * stepSize;
        float d = p.y - t;
        sum += exp(-(d * d) / (2.0 * sigma * sigma)) * rowCover(p.x, t, halfSize, r);
    }
    float cover = sum * stepSize / (sigma * 2.50662827);
    return half4(0.0, 0.0, 0.0, clamp(cover, 0.0, 1.0));
}"""

  /**
   * The thin light on the rim, worked out for each pixel instead of drawn as a
   * blurred line. A blurred line is drawn into a picture of its own and blurred
   * there, again on every frame the glass moves, which for a whole sheet's edge
   * cost more than everything else on screen. Here each pixel works out how
   * much of that blurred line would cover it from its distance to the edge (a
   * line of half-width `halfWidth` softened by a blur of `sigma`), so it looks
   * the same and costs one pass. Lit from one side (`directional` 1) it fades
   * where the edge turns away from the light, as in [HIGHLIGHT].
   */
  const val RIM = """
uniform float2 size;
uniform float4 cornerRadii;
uniform float halfWidth;
uniform float sigma;
uniform float angle;
uniform float directional;
uniform float falloff;
$ROUNDED_RECT_SDF
$ERF

half4 main(float2 coord) {
    float2 halfSize = size * 0.5;
    float2 centeredCoord = coord - halfSize;
    float radius = radiusAt(centeredCoord, cornerRadii);
    float sd = sdRoundedRect(centeredCoord, halfSize, radius);
    if (sd < -(halfWidth + 5.0 * sigma)) {
        return half4(0.0);
    }

    float scale = 1.0 / (sigma * 1.41421356);
    float cover = 0.5 * (erfApprox((halfWidth - sd) * scale) - erfApprox((-halfWidth - sd) * scale));

    float intensity = 1.0;
    if (directional > 0.5) {
        float gradRadius = min(radius * 1.5, min(halfSize.x, halfSize.y));
        float2 grad = gradSdRoundedRect(centeredCoord, halfSize, gradRadius);
        float2 normal = float2(cos(angle), sin(angle));
        intensity = pow(abs(dot(grad, normal)), falloff);
    }
    return half4(clamp(cover, 0.0, 1.0) * intensity);
}"""

  /** The thin light on the rim: brightest where the edge faces the light. */
  const val HIGHLIGHT = """
uniform float2 size;
uniform float4 cornerRadii;
layout(color) uniform half4 color;
uniform float angle;
uniform float falloff;
$ROUNDED_RECT_SDF

half4 main(float2 coord) {
    float2 halfSize = size * 0.5;
    float2 centeredCoord = coord - halfSize;
    float radius = radiusAt(centeredCoord, cornerRadii);

    float gradRadius = min(radius * 1.5, min(halfSize.x, halfSize.y));
    float2 grad = gradSdRoundedRect(centeredCoord, halfSize, gradRadius);
    float2 normal = float2(cos(angle), sin(angle));
    float d = dot(grad, normal);
    float intensity = pow(abs(d), falloff);
    return color * intensity;
}"""
}
