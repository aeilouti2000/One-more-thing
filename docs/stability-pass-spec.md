# Stability and speed pass (2026-12-03)

Follows the code audit of 2026-12-03. Goal: no lost changes, no hanging or crashing server, less work per frame and per request. **Nothing the user sees or does changes**: same screens, same motion, same features, same API shapes. No new packages.

## Rules for this pass

- Every behaviour stays as it is today; only cost, timing and failure handling change.
- Default motion is untouched (see the animation rule in memory); the React Compiler stays on.
- No new request or response fields, so old app versions (down to `APP_MIN_VERSION` 2.6.0) keep working and the backend and app can ship in either order.
- Each fix gets a test where the logic can be tested without a phone.

## A. Data safety (app)

| # | Problem | Fix |
| --- | --- | --- |
| A1 | A refresh answered with 429 or 5xx surfaced as `NETWORK`, so queued changes were retried every 0.8 s while the app counted as online, then dropped after 40 tries. | The refresh failure carries the server's status, so the change is treated as "busy" and backs off. A refresh with no answer still reports the app offline, which pauses the queue until the health probe succeeds. |
| A2 | "Busy" (408/429/502/503/504) dropped a change after about a minute. | Short-lived failures (offline, busy) never drop a change. Busy backs off up to a fixed ceiling and follows `Retry-After` when the server sends it. Only definite refusals (4xx other than those) drop a change. |
| A3 | A refresh answered with 401 cleared the account even if the session had changed meanwhile. A 401 that arrived after a refresh had finished started a second refresh. | Clear only if the session is still the one that was refreshed. Remember which access token a request sent; if the stored one has already changed, retry with it instead of refreshing again. |

## B. Server hardening

| # | Problem | Fix |
| --- | --- | --- |
| B1 | Database pool with no timeouts: requests hang instead of failing. | Pool `max` 10, connect timeout, `statement_timeout`, `idle_in_transaction_session_timeout`, TCP keep-alive. Long maintenance work raises its own limit with `set local`. |
| B2 | Photo processing could use up the 512 MB instance. | `sharp` one thread, no cache, one photo processed at a time, decode once then derive the sizes from the smaller copy, a per-user limit on upload routes. The input limit stays high enough for every photo the app can send today. |
| B3 | Adding one item renumbered every item below it, so each member re-downloaded the whole list; bulk moves ran one renumber per item. | Spaced sort values: a new or moved item takes a value between its neighbours, so only that row changes; renumber a list only when a gap runs out. Bulk actions place all items in one pass. Order read and write inside one transaction with a per-list lock. Must sort the same on every app version. |
| B4 | Two cost edits at once could leave a trip total wrong. | Read the old cost inside the transaction with a row lock. |
| B5 | Token refresh was rate-limited per IP address, so phones behind one carrier address shared a limit. | Limit refresh per refresh token; keep the per-IP limit for sign-in and sign-up. |
| B6 | The daily clean-up had no index for two of its queries, and one failing step skipped the rest. | Two partial indexes (new migration); each clean-up step runs on its own. |

## C. Speed (app)

| # | Problem | Fix |
| --- | --- | --- |
| C1 | The React Compiler silently skipped the largest screens and providers. | Remove what it cannot compile (`try`/`finally`, `try` without `catch`, ref reads and writes during render, disabled hook lint rules, use before declaration) with the same behaviour. Checked with the compiler itself. |
| C2 | The trip screen re-rendered every row every second during the undo window. | One timer at the undo deadline; rows memoised. |
| C3 | One change, push or return to the app caused two `/changes` calls and an extra `/lists` call; the widget refresh made four calls. | One sync per trigger (shared, debounced); `/lists` and `/pins` come from the `/changes` answer. |
| C4 | Screens out of view kept re-rendering. | Freeze screens that are not focused, without delaying the tab fade-through. |
| C5 | Every row built both swipe lanes up front. | Build the lanes on first touch; nothing visible changes. |
| C6 | Typing in quick-add re-rendered the list. | The text lives in the quick-add bar. |
| C7 | Saved History months grew without limit and were all read at startup. | Keep a bounded number of recent months in the saved copy. |

## D. Safety nets

- Tests for the sign-in refresh path in `lib/api.ts`.
- A GitHub workflow that runs the app and server checks on every push and pull request.

## Build result (2026-12-03)

- Built uncommitted, on top of the owner's uncommitted work. All checks green: app 222 tests, server 163 tests plus 94 database tests, type-check and lint clean. React Compiler skips no component (17 before).
- **C4 not done:** Expo Router 58 forces `freezeOnBlur: false` in its stack and tabs; a home-made freeze would change behaviour.
- **C2 extra:** History had the same once-a-second ticker (2 minutes after each purchase); it now updates once, when the undo window closes.
- **C5:** the card never waits for the lanes, so swipes act exactly as before.
- **C6:** the typed text also filters the list, so it stays in the screen; the list follows it through `useDeferredValue`.
- **B2:** the 50 MP input limit stays (the app uploads full-size photos). More than 6 photos waiting gets a 503 `SERVER_BUSY`.
- **B3:** the add answer now carries the real `sortOrder` (the field already existed and used to be 0).
- Fixed on the way: rows kept their drag handle when search turned dragging off (could save a partial order).

## Release

App fixes are JavaScript only (OTA-able). The server needs one deploy and one migration (indexes only). Neither depends on the other. Builds, updates and deploys only on the owner's word.
