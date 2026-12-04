import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CARD_FROST_DP,
  DARK_SHADE,
  DEFAULT_WALLPAPER,
  LIGHT_SHADE,
  PHOTO_BLUR_PX,
  WALLPAPER_STEPS,
  parseWallpaperSettings,
  sameChoice,
} from "./wallpaper";

test("nothing saved means no wallpaper", () => {
  assert.deepEqual(parseWallpaperSettings(null), DEFAULT_WALLPAPER);
  assert.deepEqual(parseWallpaperSettings(""), DEFAULT_WALLPAPER);
  assert.equal(DEFAULT_WALLPAPER.choice.kind, "none");
});

test("broken or unknown saved values fall back to the defaults", () => {
  assert.deepEqual(parseWallpaperSettings("{not json"), DEFAULT_WALLPAPER);
  assert.deepEqual(parseWallpaperSettings("42"), DEFAULT_WALLPAPER);
  const odd = parseWallpaperSettings(
    JSON.stringify({ choice: { kind: "builtin", id: "nope" }, blur: 9, shade: -1, frost: 1.5 }),
  );
  assert.deepEqual(odd, DEFAULT_WALLPAPER);
  const noUri = parseWallpaperSettings(JSON.stringify({ choice: { kind: "photo", uri: "" } }));
  assert.equal(noUri.choice.kind, "none");
});

test("saved choices come back as they were", () => {
  const saved = { choice: { kind: "builtin", id: "dusk" }, photo: "file:///kept.jpg", blur: 1, shade: 4, frost: 0 } as const;
  assert.deepEqual(parseWallpaperSettings(JSON.stringify(saved)), saved);
  const photo = { choice: { kind: "photo", uri: "file:///a.jpg" }, photo: "file:///a.jpg", blur: 3, shade: 0, frost: 4 };
  assert.deepEqual(parseWallpaperSettings(JSON.stringify(photo)), photo);
  const glow = { choice: { kind: "theme" }, photo: null, blur: 0, shade: 2, frost: 2 };
  assert.deepEqual(parseWallpaperSettings(JSON.stringify(glow)), glow);
});

test("every step has a value", () => {
  for (const list of [PHOTO_BLUR_PX, DARK_SHADE, LIGHT_SHADE, CARD_FROST_DP]) {
    assert.equal(list.length, WALLPAPER_STEPS);
  }
});

test("choices compare by picture", () => {
  assert.ok(sameChoice({ kind: "none" }, { kind: "none" }));
  assert.ok(sameChoice({ kind: "builtin", id: "ember" }, { kind: "builtin", id: "ember" }));
  assert.ok(!sameChoice({ kind: "builtin", id: "ember" }, { kind: "builtin", id: "dusk" }));
  assert.ok(!sameChoice({ kind: "photo", uri: "a" }, { kind: "photo", uri: "b" }));
  assert.ok(!sameChoice({ kind: "none" }, { kind: "photo", uri: "a" }));
  assert.ok(sameChoice({ kind: "theme" }, { kind: "theme" }));
  assert.ok(!sameChoice({ kind: "theme" }, { kind: "none" }));
});
