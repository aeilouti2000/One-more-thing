import { Injectable, Logger } from "@nestjs/common";
import { JWT } from "google-auth-library";

const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
/** A slow Firebase must never hold up the server. */
const SEND_TIMEOUT_MS = 5_000;

type ServiceAccount = { projectId: string; clientEmail: string; privateKey: string };

/** What happened to one message. "unregistered": the token is gone for good. */
export type FcmResult = "sent" | "unregistered" | "failed";

/**
 * The Firebase service-account key, as its raw JSON or base64 of it. Null when
 * missing or unreadable: everything then keeps going through Expo.
 */
export function readServiceAccount(raw: string | undefined): ServiceAccount | null {
  const text = raw?.trim();
  if (!text) return null;
  const json = text.startsWith("{") ? text : Buffer.from(text, "base64").toString("utf8");
  try {
    const parsed = JSON.parse(json) as Record<string, unknown>;
    const { project_id: projectId, client_email: clientEmail, private_key: privateKey } = parsed;
    if (typeof projectId !== "string" || typeof clientEmail !== "string" || typeof privateKey !== "string") {
      return null;
    }
    return { projectId, clientEmail, privateKey };
  } catch {
    return null;
  }
}

/**
 * A data-only Firebase message that expo-notifications draws itself, even on a
 * closed app: `title` and `message` are the text, `categoryId` adds the answer
 * buttons, and `body` (a JSON string) becomes the notification's `data` in the
 * app, as with Expo's own pushes.
 */
export function shopAskFcmMessage(input: {
  token: string;
  title: string;
  body: string;
  channelId: string;
  categoryId: string;
  data: Record<string, unknown>;
}) {
  return {
    token: input.token,
    android: { priority: "HIGH" as const },
    data: {
      title: input.title,
      message: input.body,
      channelId: input.channelId,
      categoryId: input.categoryId,
      body: JSON.stringify(input.data),
    },
  };
}

type FcmError = {
  error?: {
    status?: string;
    message?: string;
    details?: { errorCode?: string }[];
  };
};

/**
 * True when Firebase says the token will never work again: the app was removed
 * (UNREGISTERED), the token belongs to another Firebase project
 * (SENDER_ID_MISMATCH), or the token itself is malformed. Other bad requests
 * (a problem with the message) are not the token's fault and keep it.
 */
export function isUnregistered(status: number, body: FcmError) {
  const codes = (body.error?.details ?? []).map((detail) => detail.errorCode);
  if (codes.includes("UNREGISTERED") || codes.includes("SENDER_ID_MISMATCH")) return true;
  if (status === 404 && body.error?.status === "NOT_FOUND") return true;
  return (
    body.error?.status === "INVALID_ARGUMENT" &&
    /registration token/i.test(body.error?.message ?? "")
  );
}

/** Rejects when the promise takes longer than `ms`. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
    timer.unref?.();
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

/** Sends messages straight to Firebase (HTTP v1), for pushes Expo can't shape. */
@Injectable()
export class FcmSender {
  private readonly logger = new Logger(FcmSender.name);
  private readonly account: ServiceAccount | null;
  private client: JWT | null = null;

  constructor() {
    this.account = readServiceAccount(process.env.FCM_SERVICE_ACCOUNT);
  }

  get enabled() {
    return this.account !== null;
  }

  async send(message: ReturnType<typeof shopAskFcmMessage>): Promise<FcmResult> {
    if (!this.account) return "failed";
    try {
      this.client ??= new JWT({
        email: this.account.clientEmail,
        key: this.account.privateKey,
        scopes: [FCM_SCOPE],
      });
      // Cached by the client until shortly before it expires.
      const { token } = await withTimeout(this.client.getAccessToken(), SEND_TIMEOUT_MS);
      if (!token) return "failed";

      const response = await fetch(
        `https://fcm.googleapis.com/v1/projects/${this.account.projectId}/messages:send`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ message }),
          signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        },
      );
      if (response.ok) return "sent";

      const body = (await response.json().catch(() => ({}))) as FcmError;
      if (isUnregistered(response.status, body)) return "unregistered";
      this.logger.warn(
        `Firebase push failed with ${response.status}: ${(body.error?.message ?? "").slice(0, 300)}`,
      );
      return "failed";
    } catch (error) {
      this.logger.warn(
        `Firebase push failed: ${error instanceof Error ? error.message : "unknown"}`,
      );
      return "failed";
    }
  }
}
