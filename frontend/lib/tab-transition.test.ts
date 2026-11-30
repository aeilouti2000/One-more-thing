import assert from "node:assert/strict";
import { test } from "node:test";
import type { TabPage } from "./tab-transition";
import {
  TAB_ARRIVING,
  TAB_HAND_OVER_MS,
  TAB_HAND_OVER_RANGE,
  TAB_HIDDEN,
  TAB_IN_MS,
  TAB_LEAVING,
  TAB_OUT_MS,
  TAB_RETURNING,
  TAB_SHOWN,
  TAB_SOLID_RANGE,
  TAB_SWITCH_MS,
  TAB_ZOOM_FROM,
  switchTabPages,
  tabContentAt,
  tabHandOverEasing,
  tabZoomAt,
} from "./tab-transition";

/** The navigator steps its value 60 times a second. */
const STEP_MS = 1000 / 60;
const STEPS = Math.round(TAB_SWITCH_MS / STEP_MS);

/** A range read the way the navigator reads it: straight lines between the points. */
function across(range: { inputRange: number[]; outputRange: number[] }, at: number): number {
  const { inputRange, outputRange } = range;
  let i = 1;
  while (i < inputRange.length - 1 && inputRange[i] < at) i++;
  const [x0, x1] = [inputRange[i - 1], inputRange[i]];
  const [y0, y1] = [outputRange[i - 1], outputRange[i]];
  if (x0 === x1) return at <= x0 ? y0 : y1;
  return y0 + ((at - x0) / (x1 - x0)) * (y1 - y0);
}

/**
 * A stand-in for the tab navigator: one value per tab (0 for the open tab,
 * -1 for a tab before it, +1 for a tab after it). On a switch the two tabs
 * involved move over the whole time; any other tab jumps. Only the open tab
 * and the one just left are on screen, and the later tab is drawn over the
 * earlier one.
 */
function makeNavigator(open: number) {
  type Move = { from: number; to: number; start: number; jump: boolean };
  const side = (tab: number, focus: number) => (tab === focus ? 0 : tab > focus ? 1 : -1);
  const moves: Move[] = [0, 1, 2, 3].map((tab) => ({
    from: side(tab, open),
    to: side(tab, open),
    start: 0,
    jump: true,
  }));
  let current = open;
  let onScreen = [open];
  const value = (tab: number, at: number) => {
    const move = moves[tab];
    if (move.jump) return move.to;
    const step = Math.min(STEPS, Math.max(0, Math.round((at - move.start) / STEP_MS)));
    return move.from + (move.to - move.from) * tabHandOverEasing(step / STEPS);
  };
  const drawn = (tab: number, at: number) => across(TAB_HAND_OVER_RANGE, value(tab, at)) === 1;
  return {
    go(next: number, at: number) {
      const prev = current;
      if (prev === next) return;
      moves.forEach((_, tab) => {
        const from = value(tab, at);
        moves[tab] = { from, to: side(tab, next), start: at, jump: tab !== prev && tab !== next };
      });
      current = next;
      onScreen = [prev, next];
    },
    /** The page the user sees: the one drawn over the other, if it is drawn. */
    front(at: number) {
      const shown = onScreen.filter((tab) => drawn(tab, at));
      return shown.length ? Math.max(...shown) : null;
    },
  };
}

/** The pages' roles and the clock, played the way TabTransition.tsx plays a switch. */
function makePages(open: number) {
  const pages: TabPage[] = [0, 1, 2, 3].map((tab) =>
    tab === open ? { role: TAB_SHOWN, from: 1, zoomFrom: 1 } : { role: TAB_HIDDEN, from: 0, zoomFrom: 1 },
  );
  let current = open;
  // The clock rests at its end; a fading switch starts it again from 0.
  let startedAt = -TAB_SWITCH_MS;
  const clock = (at: number) => Math.min(TAB_SWITCH_MS, at - startedAt);
  return {
    pages,
    go(next: number, at: number) {
      const prev = current;
      if (prev === next) return;
      const plan = switchTabPages({ t: clock(at), prev: pages[prev], next: pages[next] });
      pages.forEach((_, tab) => {
        if (tab !== prev && tab !== next && plan.others) pages[tab] = plan.others;
      });
      pages[next] = plan.next;
      if (plan.prev) pages[prev] = plan.prev;
      if (plan.restart) startedAt = at;
      current = next;
    },
    content: (tab: number, at: number) => tabContentAt(pages[tab], clock(at)),
    zoom: (tab: number, at: number) => tabZoomAt(pages[tab], clock(at)),
  };
}

test("the times add up to the whole switch", () => {
  assert.equal(TAB_HAND_OVER_MS + TAB_IN_MS, TAB_SWITCH_MS);
  // The old content has gone before the screen changes hands.
  assert.ok(TAB_OUT_MS <= TAB_HAND_OVER_MS);
});

test("the navigator's value starts at 0, ends at 1 and never goes back", () => {
  assert.equal(tabHandOverEasing(0), 0);
  assert.equal(tabHandOverEasing(1), 1);
  let last = 0;
  for (let i = 0; i <= 1000; i++) {
    const now = tabHandOverEasing(i / 1000);
    assert.ok(now >= last && now <= 1);
    last = now;
  }
});

test("it passes half way between the step before the hand-over and the hand-over step", () => {
  const handOverStep = Math.round(TAB_HAND_OVER_MS / STEP_MS);
  for (let step = 0; step <= STEPS; step++) {
    const now = tabHandOverEasing(step / STEPS);
    if (step < handOverStep) assert.ok(now < 0.5, `step ${step} is still before the hand-over`);
    else assert.ok(now > 0.5, `step ${step} is after the hand-over`);
  }
});

test("animations off: every page is drawn, wherever the navigator's value is", () => {
  for (const at of [-1, -0.5, 0, 0.5, 0.75, 1]) assert.equal(across(TAB_SOLID_RANGE, at), 1, `at ${at}`);
});

test("a page is drawn while it is under, and for the near half while it is over", () => {
  for (const at of [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5]) {
    assert.equal(across(TAB_HAND_OVER_RANGE, at), 1, `at ${at}`);
  }
  for (const at of [0.5001, 0.75, 1]) assert.equal(across(TAB_HAND_OVER_RANGE, at), 0, `at ${at}`);
});

test("the screen changes hands at the hand-over, in both directions, and is never empty", () => {
  for (let from = 0; from < 4; from++) {
    for (let to = 0; to < 4; to++) {
      if (from === to) continue;
      const nav = makeNavigator(from);
      nav.go(to, 0);
      for (let at = 0; at < TAB_HAND_OVER_MS - STEP_MS / 2; at += STEP_MS) {
        assert.equal(nav.front(at), from, `${from} > ${to}: the old page is still in front at ${at} ms`);
      }
      for (let at = TAB_HAND_OVER_MS; at <= TAB_SWITCH_MS; at += STEP_MS) {
        assert.equal(nav.front(at), to, `${from} > ${to}: the new page is in front at ${at} ms`);
      }
    }
  }
});

test("there and back: there is a page on screen at every moment", () => {
  for (let from = 0; from < 4; from++) {
    for (let to = 0; to < 4; to++) {
      if (from === to) continue;
      for (let gap = 0; gap <= 400; gap += 10) {
        const nav = makeNavigator(from);
        nav.go(to, 0);
        nav.go(from, gap);
        for (let at = 0; at <= gap + 600; at += 4) {
          assert.notEqual(nav.front(at), null, `${from} > ${to} > ${from}, ${gap} ms apart, at ${at} ms`);
        }
      }
    }
  }
});

test("a page at rest: the open tab's is whole, any other tab's has no content", () => {
  for (const t of [0, 50, TAB_HAND_OVER_MS, TAB_SWITCH_MS]) {
    assert.equal(tabContentAt({ role: TAB_SHOWN, from: 0, zoomFrom: 0.5 }, t), 1);
    assert.equal(tabZoomAt({ role: TAB_SHOWN, from: 0, zoomFrom: 0.5 }, t), 1);
    assert.equal(tabContentAt({ role: TAB_HIDDEN, from: 1, zoomFrom: 0.5 }, t), 0);
    assert.equal(tabZoomAt({ role: TAB_HIDDEN, from: 1, zoomFrom: 0.5 }, t), 1);
  }
});

test("fade through: the old content goes first, then the new content comes in and grows", () => {
  const sim = makePages(0);
  sim.go(2, 0);

  assert.equal(sim.content(0, 0), 1);
  assert.ok(sim.content(0, TAB_OUT_MS / 2) < 1 && sim.content(0, TAB_OUT_MS / 2) > 0);
  assert.equal(sim.content(0, TAB_OUT_MS), 0);
  // The page being left only fades: it never changes size.
  for (let at = 0; at <= TAB_SWITCH_MS; at += 5) assert.equal(sim.zoom(0, at), 1);

  // Empty and a little small until the screen is its own.
  for (let at = 0; at <= TAB_HAND_OVER_MS; at += 5) {
    assert.equal(sim.content(2, at), 0);
    assert.equal(sim.zoom(2, at), TAB_ZOOM_FROM);
  }
  const half = TAB_HAND_OVER_MS + TAB_IN_MS / 2;
  assert.ok(sim.content(2, half) > 0.5 && sim.content(2, half) < 1);
  assert.ok(sim.zoom(2, half) > TAB_ZOOM_FROM && sim.zoom(2, half) < 1);
  // It only ever gets more visible and bigger.
  let [content, zoom] = [0, TAB_ZOOM_FROM];
  for (let at = 0; at <= TAB_SWITCH_MS + 50; at += 2) {
    assert.ok(sim.content(2, at) >= content && sim.zoom(2, at) >= zoom, `at ${at} ms`);
    [content, zoom] = [sim.content(2, at), sim.zoom(2, at)];
  }
});

test("at the end of the clock nothing is left to put back", () => {
  const sim = makePages(0);
  sim.go(2, 0);
  // Arriving has become whole, leaving has become empty, without a change of role.
  assert.equal(sim.pages[2].role, TAB_ARRIVING);
  assert.equal(sim.pages[0].role, TAB_LEAVING);
  for (const at of [TAB_SWITCH_MS, TAB_SWITCH_MS + 1, 5000]) {
    assert.equal(sim.content(2, at), 1);
    assert.equal(sim.zoom(2, at), 1);
    assert.equal(sim.content(0, at), 0);
  }
  // And the next switch starts from exactly there.
  sim.go(0, 5000);
  assert.equal(sim.content(2, 5000), 1);
  assert.equal(sim.content(0, 5000), 0);
  assert.equal(sim.content(0, 5000 + TAB_SWITCH_MS), 1);
  assert.equal(sim.content(2, 5000 + TAB_SWITCH_MS), 0);
});

test("the old and the new content are never seen together", () => {
  for (const [from, to] of [
    [1, 3],
    [3, 0],
  ]) {
    const nav = makeNavigator(from);
    const sim = makePages(from);
    nav.go(to, 0);
    sim.go(to, 0);
    for (let at = 0; at <= TAB_SWITCH_MS; at += 2) {
      const front = nav.front(at);
      // While the old page is the one in front the new one has no content yet,
      // and by the time the new one is in front the old content has gone.
      if (front === from) assert.equal(sim.content(to, at), 0, `new content at ${at} ms`);
      if (front === to) assert.equal(sim.content(from, at), 0, `old content at ${at} ms`);
    }
  }
});

test("there and back before the hand-over: the content returns from where it was", () => {
  const sim = makePages(0);
  sim.go(1, 0);
  const wasAt = sim.content(0, 40);
  assert.ok(wasAt > 0 && wasAt < 1);

  sim.go(0, 40);
  assert.equal(sim.pages[0].role, TAB_RETURNING);
  // No jump when the role changes, never emptied on the way back.
  assert.equal(sim.content(0, 40), wasAt);
  for (let at = 40; at <= 400; at += 2) {
    assert.ok(sim.content(0, at) >= wasAt, `at ${at} ms`);
    assert.equal(sim.zoom(0, at), 1);
    assert.equal(sim.content(1, at), 0);
  }
  assert.equal(sim.content(0, 40 + TAB_IN_MS), 1);
});

test("there and back after the hand-over: an ordinary switch", () => {
  const sim = makePages(0);
  sim.go(1, 0);
  const wasAt = sim.content(1, 180);
  assert.ok(wasAt > 0 && wasAt < 1);
  sim.go(0, 180);
  assert.equal(sim.pages[0].role, TAB_ARRIVING);
  // The page being left fades from where it had got to, without a jump, and keeps its size.
  assert.equal(sim.content(1, 180), wasAt);
  assert.equal(sim.zoom(1, 180), sim.zoom(1, 400));
  assert.equal(sim.content(1, 180 + TAB_OUT_MS), 0);
  assert.equal(sim.content(0, 180 + TAB_SWITCH_MS), 1);
});

test("a third tab, after very quick taps, rests like any tab that is not open", () => {
  const sim = makePages(0);
  sim.go(1, 0);
  sim.go(2, 30);
  assert.equal(sim.pages[0].role, TAB_HIDDEN);
  for (let at = 30; at <= 400; at += 5) assert.equal(sim.content(0, at), 0);
  assert.equal(sim.content(2, 30 + TAB_SWITCH_MS), 1);
  assert.equal(sim.content(1, 30 + TAB_SWITCH_MS), 0);
});

test("whatever is tapped and when, it ends with the open tab whole and the others empty", () => {
  for (let first = 0; first < 4; first++) {
    for (let second = 0; second < 4; second++) {
      for (let third = 0; third < 4; third++) {
        for (let gap = 0; gap <= 400; gap += 10) {
          const sim = makePages(first);
          sim.go(second, 0);
          sim.go(third, gap);
          const end = gap + TAB_SWITCH_MS;
          for (let tab = 0; tab < 4; tab++) {
            const label = `${first} > ${second} > ${third}, ${gap} ms apart, tab ${tab}`;
            assert.equal(sim.content(tab, end), tab === third ? 1 : 0, `content, ${label}`);
            if (tab === third) assert.equal(sim.zoom(tab, end), 1, `zoom, ${label}`);
            // On the way there nothing goes outside its range.
            for (let at = 0; at <= end; at += 5) {
              const [c, z] = [sim.content(tab, at), sim.zoom(tab, at)];
              assert.ok(c >= 0 && c <= 1 && z >= TAB_ZOOM_FROM && z <= 1, `${label} at ${at} ms`);
            }
          }
        }
      }
    }
  }
});

test("after animations were off: pages that were all left whole fade like any other", () => {
  // With animations off (and in the unfolded layout) every page is whole.
  const sim = makePages(0);
  for (const tab of [1, 2, 3]) sim.pages[tab] = { role: TAB_SHOWN, from: 1, zoomFrom: 1 };

  sim.go(3, 0);
  // The page being opened starts from nothing (it is not on screen yet), the
  // page being left fades from whole, and the others are put to rest.
  assert.equal(sim.content(3, 0), 0);
  assert.equal(sim.content(0, 0), 1);
  assert.equal(sim.content(0, TAB_OUT_MS), 0);
  assert.equal(sim.content(1, 0), 0);
  assert.equal(sim.content(2, 0), 0);
  assert.equal(sim.content(3, TAB_SWITCH_MS), 1);
});

test("the first page of all is simply shown", () => {
  const plan = switchTabPages({
    t: TAB_SWITCH_MS,
    prev: null,
    next: { role: TAB_HIDDEN, from: 0, zoomFrom: 1 },
  });
  assert.equal(plan.next.role, TAB_SHOWN);
  assert.equal(plan.prev, null);
  assert.equal(plan.restart, false);
});
