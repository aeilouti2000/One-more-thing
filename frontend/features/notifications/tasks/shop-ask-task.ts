import { isRunningInExpoGo, requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";
import {
  handleShopAskAction,
  isShopAskAction,
  type ResponseLike,
} from "@/features/notifications/api/shop-ask-actions";

/**
 * Answers "Anything missing?" from the notification while the Android app is
 * closed or in the background, without opening it. Android starts the app's
 * code with no screen and runs this task with the button's response, so the
 * sign-in, token refresh and API calls are the same ones the app uses.
 *
 * Imported first by index.js: the task must be defined before Android runs it.
 * The task also runs for data-only pushes that arrive; those carry no button
 * and are skipped here.
 */
export const SHOP_ASK_TASK = "omt-shop-ask-answer";

type TaskManagerModule = typeof import("expo-task-manager");

/** Kept apart from push.ts, which imports this file (no import cycle). */
async function loadNotifications() {
  try {
    return await import("expo-notifications");
  } catch {
    return null;
  }
}

/** expo-task-manager is native: an APK older than 2.9.4 doesn't have it. */
function taskManager(): TaskManagerModule | null {
  if (Platform.OS !== "android" || isRunningInExpoGo()) return null;
  if (!requireOptionalNativeModule("ExpoTaskManager")) return null;
  try {
    // Optional: only builds with the native module have it (checked above).
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("expo-task-manager") as TaskManagerModule;
  } catch {
    return null;
  }
}

const TaskManager = taskManager();

TaskManager?.defineTask<unknown>(SHOP_ASK_TASK, async ({ data, error }) => {
  if (error || !data || typeof data !== "object") return;
  const response = data as ResponseLike;
  if (typeof response.actionIdentifier !== "string" || !isShopAskAction(response)) return;
  const Notifications = await loadNotifications();
  if (!Notifications) return;
  await handleShopAskAction(Notifications, response);
});

let registered: Promise<boolean> | null = null;

/**
 * Registers the task with the notification library. True once registered:
 * the answer buttons can then stay in the background instead of opening the app.
 */
export function registerShopAskTask(): Promise<boolean> {
  if (!TaskManager) return Promise.resolve(false);
  registered ??= (async () => {
    try {
      const Notifications = await loadNotifications();
      if (!Notifications) return false;
      await Notifications.registerTaskAsync(SHOP_ASK_TASK);
      return true;
    } catch {
      registered = null;
      return false;
    }
  })();
  return registered;
}

void registerShopAskTask();
