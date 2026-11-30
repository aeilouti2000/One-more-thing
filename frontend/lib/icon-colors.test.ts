import assert from "node:assert/strict";
import { test } from "node:test";
import { iconColor } from "./icon-colors";

test("an icon has one colour, outline or not", () => {
  assert.equal(iconColor("home-outline", "dark"), iconColor("home", "dark"));
  assert.equal(iconColor("notifications-outline", "light"), iconColor("notifications", "light"));
});

test("light themes get a deeper shade", () => {
  assert.notEqual(iconColor("home", "light"), iconColor("home", "dark"));
});

test("an icon with no colour of its own still always gets the same one", () => {
  const first = iconColor("some-new-icon-outline", "dark");
  assert.match(first, /^#[0-9A-F]{6}$/);
  assert.equal(iconColor("some-new-icon", "dark"), first);
});
