import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { type ExecutionContext, Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ThrottlerGuard } from "@nestjs/throttler";
import type { AppConfig } from "../config/env";

type ThrottledRequest = {
  ip?: string;
  path?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
};

const REFRESH_PATH = "/api/auth/refresh";

/**
 * POST /auth/refresh is counted per sign-in (per refresh token), not per IP
 * address: mobile carriers put many phones behind one address, and they all
 * refresh every 15 minutes. A request without a token falls back to its IP.
 * Only a hash of the token is kept as the counter's name.
 */
export function refreshTracker(req: ThrottledRequest): Promise<string> {
  const body = req.body as { refreshToken?: unknown } | undefined;
  const token = typeof body?.refreshToken === "string" ? body.refreshToken : "";
  if (!token) return Promise.resolve(req.ip ?? "unknown");
  return Promise.resolve(`refresh:${createHash("sha256").update(token).digest("hex").slice(0, 32)}`);
}

/**
 * A second, looser limit on refresh per IP address, so one address cannot try
 * token after token: high enough for hundreds of phones behind one carrier
 * address. Registered in app.module.ts; it only counts refresh requests.
 */
export const REFRESH_IP_THROTTLER = {
  name: "refresh-ip",
  ttl: 60_000,
  limit: 300,
  skipIf: (context: ExecutionContext) =>
    (context.switchToHttp().getRequest<ThrottledRequest>().path ?? "").toLowerCase() !== REFRESH_PATH,
  getTracker: (req: ThrottledRequest) => Promise.resolve(req.ip ?? "unknown"),
};

/**
 * Counts requests per signed-in user instead of per IP address, so two people
 * shopping on the same Wi-Fi don't use up each other's allowance.
 *
 * Only a token with a valid signature counts as a user; anything else, and
 * every /auth route (login, codes), stays limited per IP address.
 */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  @Inject(ConfigService)
  private readonly config: ConfigService<AppConfig, true>;

  protected async getTracker(req: ThrottledRequest): Promise<string> {
    const ip = req.ip ?? "unknown";
    if (req.path?.toLowerCase().startsWith("/api/auth")) return ip;
    const header = req.headers?.authorization;
    const token = typeof header === "string" && header.startsWith("Bearer ") ? header.slice(7) : "";
    const userId = token ? this.verifiedUserId(token) : null;
    return userId ? `user:${userId}` : ip;
  }

  /** The token's user id, when it is signed with our secret and not expired. */
  private verifiedUserId(token: string): string | null {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [head, body, signature] = parts;
    try {
      const header = JSON.parse(Buffer.from(head, "base64url").toString("utf8")) as { alg?: string };
      if (header.alg !== "HS256") return null;
      const secret = this.config.get("JWT_ACCESS_SECRET", { infer: true });
      const expected = createHmac("sha256", secret).update(`${head}.${body}`).digest();
      const given = Buffer.from(signature, "base64url");
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
      const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as {
        sub?: unknown;
        exp?: unknown;
      };
      if (typeof payload.exp !== "number" || payload.exp * 1000 < Date.now()) return null;
      return typeof payload.sub === "string" ? payload.sub : null;
    } catch {
      return null;
    }
  }
}
