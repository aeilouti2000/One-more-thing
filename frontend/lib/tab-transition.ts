/**
 * Moving between the bottom tabs: a "fade through".
 *
 * The page being left fades its content out quickly; then the page being
 * opened fades its content in, growing a little as it comes. Only content
 * moves. The header band (or glass pane) and the page background stay solid
 * the whole time, so the top of the screen never turns pale.
 *
 * This file is the timing and the rules: plain numbers, no React and no
 * animation library, so all of it can be tested. `components/ui/TabTransition.tsx`
 * plays it on the pages.
 *
 * Two things move, on purpose in two different ways.
 *
 * 1. Which page is on screen. While two pages are on screen together, the
 *    one whose tab comes later in the bar is always drawn over the other,
 *    whichever of them is being opened, and every page paints its own
 *    background. So the page over has to get out of the way, or stay out of
 *    the way, at the right moment: the "hand-over". This uses the tab
 *    navigator's own value for each page (0 for the open tab, -1 for a tab
 *    before it, +1 for a tab after it), because that value only starts to
 *    move once the new page is really on screen. The page under is always
 *    drawn; the page over is hidden for half of the way, with a clean cut
 *    (`TAB_HAND_OVER_RANGE`, `tabHandOverEasing`).
 *
 * 2. What the page shows. Each tab's page has a role (`TabPage`) and all the
 *    tabs share one clock that runs from 0 to `TAB_SWITCH_MS` on every
 *    switch. How visible a page's content is, and how big, follows from its
 *    role and the clock alone (`tabContentAt`, `tabZoomAt`). Nothing waits on
 *    a timer and nothing has to be put back afterwards: at the end of the
 *    clock a page that was arriving is simply whole, and one that was leaving
 *    is simply empty.
 */

/** The page being left: how long its content takes to fade out. */
export const TAB_OUT_MS = 90;
/** When the screen passes from the page being left to the page being opened. */
export const TAB_HAND_OVER_MS = 100;
/** The page being opened: how long its content takes to fade in and grow. */
export const TAB_IN_MS = 200;
/** The whole switch. The navigator keeps the page being left on screen this long. */
export const TAB_SWITCH_MS = TAB_HAND_OVER_MS + TAB_IN_MS;
/** The size the opening page's content grows from. */
export const TAB_ZOOM_FROM = 0.95;

/**
 * Whether a page is drawn, from the navigator's value for it. The page under
 * (0 to -1) always is. The page over (0 to +1) is drawn for the half next to
 * 0 and hidden for the other half, with a clean cut between: a soft edge
 * here would let the band turn pale again.
 */
export const TAB_HAND_OVER_RANGE = {
  inputRange: [-1, 0, 0.5, 0.5, 1],
  outputRange: [1, 1, 1, 0, 0],
};

/** The navigator moves its value in steps, 60 of them a second. */
const STEP_MS = 1000 / 60;

/**
 * How the navigator's value moves during a switch (0 at the start, 1 at the
 * end). It passes the half-way mark, where the screen changes hands, at
 * `TAB_HAND_OVER_MS`, not in the middle of the time.
 *
 * The mark is put half a step early. Both pages cross it between the same
 * two steps then; exactly on a step, the page going away would stay one step
 * longer than the page arriving takes to show.
 */
export function tabHandOverEasing(t: number): number {
  const mark = (TAB_HAND_OVER_MS - STEP_MS / 2) / TAB_SWITCH_MS;
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t < mark ? (0.5 * t) / mark : 0.5 + (0.5 * (t - mark)) / (1 - mark);
}

/**
 * Animations off: every page is simply drawn, whatever the navigator's value
 * for it is, and the navigator's own taking of the old page off the screen is
 * the swap. That can only happen after the new page has been put on screen,
 * so there is never a frame with no page, however busy the phone is. (Hiding
 * the old page by its value, even in "no time", can come a frame before the
 * new page is drawn.)
 */
export const TAB_SOLID_RANGE = {
  inputRange: [-1, 1],
  outputRange: [1, 1],
};

/** The open tab's page, at rest: whole. */
export const TAB_SHOWN = 0;
/** Any other tab's page, at rest: no content. */
export const TAB_HIDDEN = 1;
/** Being left: its content fades out from where it was. */
export const TAB_LEAVING = 2;
/** Being opened: empty and a little small until the hand-over, then it fades in and grows. */
export const TAB_ARRIVING = 3;
/** Opened again while it was still the page on screen: its content comes back from where it was. */
export const TAB_RETURNING = 4;

/**
 * One tab's page. `from` and `zoomFrom` are how visible and how big its
 * content was when it took its role; only the roles that start from there
 * (leaving, returning) read them.
 */
export type TabPage = { role: number; from: number; zoomFrom: number };

function part(of: number): number {
  "worklet";
  return of <= 0 ? 0 : of >= 1 ? 1 : of;
}

/** Quick at first, then settling. */
function easeOut(of: number): number {
  "worklet";
  return 1 - (1 - part(of)) ** 3;
}

/** How visible a page's content is, `t` ms into the switch. 0 to 1. */
export function tabContentAt(page: TabPage, t: number): number {
  "worklet";
  switch (page.role) {
    case TAB_SHOWN:
      return 1;
    case TAB_LEAVING:
      return page.from * (1 - part(t / TAB_OUT_MS));
    case TAB_ARRIVING:
      return easeOut((t - TAB_HAND_OVER_MS) / TAB_IN_MS);
    case TAB_RETURNING:
      return page.from + (1 - page.from) * easeOut(t / TAB_IN_MS);
    default:
      return 0;
  }
}

/** The size of what is under a page's header, `t` ms into the switch. 1 is full size. */
export function tabZoomAt(page: TabPage, t: number): number {
  "worklet";
  switch (page.role) {
    case TAB_LEAVING:
      // It only fades. It keeps whatever size it had.
      return page.zoomFrom;
    case TAB_ARRIVING:
      return TAB_ZOOM_FROM + (1 - TAB_ZOOM_FROM) * easeOut((t - TAB_HAND_OVER_MS) / TAB_IN_MS);
    case TAB_RETURNING:
      return page.zoomFrom + (1 - page.zoomFrom) * easeOut(t / TAB_IN_MS);
    default:
      return 1;
  }
}

export type TabSwitch = {
  /** The page being opened. */
  next: TabPage;
  /** The page being left. Null: it is left as it is. */
  prev: TabPage | null;
  /** Any other tab's page. Null: left as they are. */
  others: TabPage | null;
  /** Start the clock again from 0. */
  restart: boolean;
};

/**
 * What the pages become when the open tab changes, `t` ms into the switch
 * before it (or at its end). `prev` is null when there is no page to leave
 * (the first page of all).
 *
 * This is only for where content fades. With animations off, and in the
 * unfolded layout, every page is simply whole all the time and the navigator
 * alone swaps them.
 */
export function switchTabPages({
  t,
  prev,
  next,
}: {
  t: number;
  prev: TabPage | null;
  next: TabPage;
}): TabSwitch {
  "worklet";
  if (prev === null) {
    return {
      next: { role: TAB_SHOWN, from: 1, zoomFrom: 1 },
      prev: null,
      others: null,
      restart: false,
    };
  }

  const leaving: TabPage = {
    role: TAB_LEAVING,
    from: tabContentAt(prev, t),
    zoomFrom: tabZoomAt(prev, t),
  };
  // A tab that is neither of the two: the navigator has taken its page off
  // already (three quick taps). It rests like every tab that is not open.
  const others: TabPage = { role: TAB_HIDDEN, from: 0, zoomFrom: 1 };

  // Two quick taps, there and back: the page being opened was being left a
  // moment ago and the screen has not changed hands yet, so it is still the
  // one on screen. Its content comes back from where it is; starting again
  // from nothing would flash an empty page.
  if (next.role === TAB_LEAVING && t < TAB_HAND_OVER_MS) {
    return {
      next: { role: TAB_RETURNING, from: tabContentAt(next, t), zoomFrom: tabZoomAt(next, t) },
      prev: leaving,
      others,
      restart: true,
    };
  }

  return {
    next: { role: TAB_ARRIVING, from: 0, zoomFrom: TAB_ZOOM_FROM },
    prev: leaving,
    others,
    restart: true,
  };
}
