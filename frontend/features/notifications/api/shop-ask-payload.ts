/** The parts of an "Anything missing?" notification that need no native code. */

export type ContentLike = { data?: unknown; dataString?: unknown };

/**
 * The notification's data. The background task gets it unparsed, as the
 * `dataString` JSON; listeners get it parsed, as `data`.
 */
export function contentData(content: ContentLike): Record<string, unknown> {
  if (content.data && typeof content.data === "object") return content.data as Record<string, unknown>;
  if (typeof content.dataString === "string") {
    try {
      const parsed: unknown = JSON.parse(content.dataString);
      if (parsed && typeof parsed === "object") return parsed as Record<string, unknown>;
    } catch {
      // Not ours.
    }
  }
  return {};
}

/** Sent straight through Firebase: the phone shows it only while the app is closed. */
export function isDirectShopAsk(content: ContentLike) {
  const data = contentData(content);
  return data.type === "shop_ask" && data.direct === true;
}

/**
 * Taps already answered. The same response can arrive by several routes: the
 * listener and the launch response, and on Android the background task too,
 * after which the app's listener still gets it when the app next opens. That
 * last one is a different run of the app, so the keys are also stored.
 */
const answered = new Set<string>();
const ANSWERED_KEY = "omt.shopAsk.answered";
const ANSWERED_KEEP = 30;

function storage() {
  try {
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {
    // Some runtimes hide localStorage.
  }
  return null;
}

function storedAnswers(): string[] {
  try {
    const parsed: unknown = JSON.parse(storage()?.getItem(ANSWERED_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === "string") : [];
  } catch {
    return [];
  }
}

function writeAnswers(keys: string[]) {
  try {
    storage()?.setItem(ANSWERED_KEY, JSON.stringify(keys.slice(-ANSWERED_KEEP)));
  } catch {
    // The in-memory set still covers this run.
  }
}

export function isAnswered(key: string) {
  return answered.has(key) || storedAnswers().includes(key);
}

export function markAnswered(key: string) {
  answered.add(key);
  writeAnswers([...storedAnswers().filter((entry) => entry !== key), key]);
}

export function forgetAnswer(key: string) {
  answered.delete(key);
  writeAnswers(storedAnswers().filter((entry) => entry !== key));
}

/** For tests: forgets this run's answers, as a new run of the app would. */
export function resetAnswersInMemory() {
  answered.clear();
}
