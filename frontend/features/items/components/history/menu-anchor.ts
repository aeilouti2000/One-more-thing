/** A button's place on screen, as `measureInWindow` reports it. */
export type Anchor = { x: number; y: number; width: number; height: number };

/**
 * The button's place on screen for the menu to open under. `measureInWindow`
 * can report a chip inside the History list too high (by the cards above it),
 * so it is checked against where the finger touched: if the touch lies outside
 * the measured box, the box is moved to sit on the touch.
 */
export function anchorUnderTouch(
  measured: Anchor,
  pageX: number,
  pageY: number,
): Anchor {
  const slack = 4;
  const insideY =
    pageY >= measured.y - slack &&
    pageY <= measured.y + measured.height + slack;
  const insideX =
    pageX >= measured.x - slack && pageX <= measured.x + measured.width + slack;
  return {
    ...measured,
    y: insideY ? measured.y : pageY - measured.height / 2,
    x: insideX ? measured.x : Math.max(0, pageX - measured.width / 2),
  };
}
