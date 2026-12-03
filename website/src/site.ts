import app from "../../frontend/app.json";

export const APP_NAME = "One More Thing";
/** The same address the app uses on About & help. */
export const SUPPORT_EMAIL = "onemorething95@gmail.com";
export const API_URL = "https://one-more-thing-api.onrender.com/api";
/** The version in the app's own config; the API's answer replaces it when it is reachable. */
export const APP_VERSION: string = app.expo.version;

export type Release = { version: string; downloadUrl: string | null };

let cached: Promise<Release> | undefined;

/**
 * The latest version and the link to its APK, asked from the API once per build.
 * The API may be asleep and slow to wake, so a build waits for it; the local dev server does not.
 * The page asks again in the browser, so a new release shows without rebuilding the site.
 */
export function getRelease(): Promise<Release> {
  cached ??= (async () => {
    const fallback: Release = { version: APP_VERSION, downloadUrl: null };
    try {
      const response = await fetch(`${API_URL}/app/release`, { signal: AbortSignal.timeout(import.meta.env.DEV ? 3000 : 30000) });
      if (!response.ok) return fallback;
      const data = (await response.json()) as { latestVersion?: string | null; downloadUrl?: string | null };
      return { version: data.latestVersion || APP_VERSION, downloadUrl: data.downloadUrl || null };
    } catch {
      return fallback;
    }
  })();
  return cached;
}
