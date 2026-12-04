import assert from "node:assert/strict";
import { test } from "node:test";
import { glassThemeMove, isGlassThemeOffered, isGlassThemeRetired, themeInUse } from "./glass-theme";

test("Glass is offered on Android 15 and newer with real glass", () => {
  assert.equal(isGlassThemeOffered("android", 35, true), true);
  assert.equal(isGlassThemeOffered("android", 37, true), true);
});

test("Glass is not offered on Android 14 and older, or without real glass", () => {
  assert.equal(isGlassThemeOffered("android", 34, true), false);
  assert.equal(isGlassThemeOffered("android", 33, true), false);
  assert.equal(isGlassThemeOffered("android", 29, false), false);
  assert.equal(isGlassThemeOffered("android", 36, false), false);
});

test("iPhone and web keep Glass", () => {
  assert.equal(isGlassThemeOffered("ios", "18.2", false), true);
  assert.equal(isGlassThemeOffered("web", undefined, false), true);
});

test("a saved Glass shows as Dark only where Glass is not offered", () => {
  assert.equal(themeInUse("glass", false), "dark");
  assert.equal(themeInUse("glass", true), "glass");
  for (const saved of ["system", "light", "dark"] as const) {
    assert.equal(themeInUse(saved, false), saved);
    assert.equal(themeInUse(saved, true), saved);
  }
});

test("Glass is retired only on Android phones that offered it", () => {
  assert.equal(isGlassThemeRetired("android", true), true);
  assert.equal(isGlassThemeRetired("android", false), false);
  assert.equal(isGlassThemeRetired("ios", true), false);
  assert.equal(isGlassThemeRetired("web", true), false);
});

test("a saved Glass moves to Dark with glass sheets and the theme glow", () => {
  assert.deepEqual(glassThemeMove("glass", true, false), {
    preference: "dark",
    glassSheets: true,
    themeWallpaper: true,
  });
  // A wallpaper the person already chose stays.
  assert.equal(glassThemeMove("glass", true, true)?.themeWallpaper, false);
  assert.equal(glassThemeMove("glass", false, false), null);
  for (const saved of ["system", "light", "dark"] as const) {
    assert.equal(glassThemeMove(saved, true, false), null);
  }
});
