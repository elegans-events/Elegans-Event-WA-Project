import { ERROR_CODES } from "@elegans/shared";
import type { Context, MiddlewareHandler } from "hono";
import { createHash } from "node:crypto";
import type { Logger } from "pino";
import type { AppEnv } from "../env.js";
import type { AppBindings } from "../types.js";
import { AppError } from "./errors.js";

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  resetEpochSeconds: number;
}

export interface RateLimiterStore {
  consume(
    key: string,
    limit: number,
    windowMs: number,
  ): Promise<RateLimitResult>;
}

interface BucketEntry {
  timestamps: number[];
}

export class InMemoryRateLimiter implements RateLimiterStore {
  private readonly buckets = new Map<string, BucketEntry>();
  private readonly maxKeys: number;

  constructor(maxKeys: number = 10_000) {
    this.maxKeys = maxKeys;
  }

  private pruneExpired(now: number, maxWindowMs: number): void {
    const cutoff = now - maxWindowMs;
    for (const [key, entry] of this.buckets.entries()) {
      if (entry.timestamps.every((ts) => ts <= cutoff)) {
        this.buckets.delete(key);
      }
    }
  }

  public consume(
    key: string,
    limit: number,
    windowMs: number,
  ): Promise<RateLimitResult> {
    const now = Date.now();
    const windowStart = now - windowMs;

    if (!this.buckets.has(key) && this.buckets.size >= this.maxKeys) {
      this.pruneExpired(now, windowMs);
      if (this.buckets.size >= this.maxKeys) {
        const oldestKey = this.buckets.keys().next().value;
        if (oldestKey !== undefined) {
          this.buckets.delete(oldestKey);
        }
      }
    }

    const existing = this.buckets.get(key) ?? { timestamps: [] };
    const recent = existing.timestamps.filter((ts) => ts > windowStart);

    if (recent.length >= limit) {
      const oldestInWindow = recent[0] ?? now;
      const retryAfterMs = Math.max(1000, oldestInWindow + windowMs - now);
      this.buckets.set(key, { timestamps: recent });
      return Promise.resolve({
        allowed: false,
        limit,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
        resetEpochSeconds: Math.ceil((oldestInWindow + windowMs) / 1000),
      });
    }

    recent.push(now);
    this.buckets.set(key, { timestamps: recent });

    return Promise.resolve({
      allowed: true,
      limit,
      remaining: Math.max(0, limit - recent.length),
      retryAfterSeconds: 0,
      resetEpochSeconds: Math.ceil((now + windowMs) / 1000),
    });
  }
}

interface UpstashPipelineEntry {
  result?: unknown;
  error?: string;
}

export class UpstashRedisRateLimiter implements RateLimiterStore {
  private readonly restUrl: string;
  private readonly token: string | undefined;
  private readonly logger: Logger | undefined;
  private readonly fallback: RateLimiterStore;

  constructor(options: {
    restUrl: string;
    token?: string | undefined;
    logger?: Logger | undefined;
    fallback?: RateLimiterStore | undefined;
  }) {
    this.restUrl = options.restUrl.replace(/\/+$/, "");
    this.token = options.token;
    this.logger = options.logger;
    this.fallback = options.fallback ?? new InMemoryRateLimiter();
  }

  private async pipeline(
    commands: Array<Array<string | number>>,
  ): Promise<UpstashPipelineEntry[]> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }

    const response = await fetch(`${this.restUrl}/pipeline`, {
      method: "POST",
      headers,
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(2000),
    });

    if (!response.ok) {
      throw new Error(`Upstash Redis pipeline failed with HTTP ${response.status}`);
    }

    const data: unknown = await response.json();
    if (!Array.isArray(data)) {
      throw new Error("Upstash Redis pipeline returned non-array response");
    }
    return data.map((entry): UpstashPipelineEntry =>
      entry && typeof entry === "object" ? (entry as UpstashPipelineEntry) : {},
    );
  }

  public async consume(
    key: string,
    limit: number,
    windowMs: number,
  ): Promise<RateLimitResult> {
    const redisKey = `ratelimit:${key}`;
    try {
      const results = await this.pipeline([
        ["INCR", redisKey],
        ["PTTL", redisKey],
      ]);

      const countEntry = results[0];
      const pttlEntry = results[1];
      if (countEntry?.error || pttlEntry?.error) {
        throw new Error(countEntry?.error ?? pttlEntry?.error);
      }

      const count = Number(countEntry?.result ?? 1);
      let pttl = Number(pttlEntry?.result ?? -1);

      if (count === 1 || pttl < 0) {
        await this.pipeline([["PEXPIRE", redisKey, windowMs]]);
        pttl = windowMs;
      }

      const ttlMs = pttl > 0 ? pttl : windowMs;
      const now = Date.now();
      const allowed = count <= limit;

      return {
        allowed,
        limit,
        remaining: Math.max(0, limit - count),
        retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil(ttlMs / 1000)),
        resetEpochSeconds: Math.ceil((now + ttlMs) / 1000),
      };
    } catch (err) {
      this.logger?.warn(
        {
          err: err instanceof Error ? err.message : String(err),
          policy: key.split(":")[0],
        },
        "Redis rate-limit store unavailable; falling back to in-memory limiter",
      );
      return this.fallback.consume(key, limit, windowMs);
    }
  }
}

export function createRateLimiterFromEnv(
  env: AppEnv,
  logger?: Logger,
): RateLimiterStore {
  const rawUrl = env.RATE_LIMIT_REDIS_URL?.trim();
  if (!rawUrl) {
    return new InMemoryRateLimiter();
  }

  if (rawUrl.startsWith("https://") || rawUrl.startsWith("http://")) {
    try {
      const parsed = new URL(rawUrl);
      const rawAuthToken = parsed.password || parsed.username;
      const rawPathToken = parsed.pathname.replace(/^\/+/, "");
      const authToken = rawAuthToken
        ? decodeURIComponent(rawAuthToken)
        : undefined;
      const pathToken = rawPathToken
        ? decodeURIComponent(rawPathToken)
        : undefined;
      const token = authToken ?? pathToken;
      const restUrl = `${parsed.protocol}//${parsed.host}`;
      return new UpstashRedisRateLimiter({
        restUrl,
        token,
        logger,
      });
    } catch (err) {
      logger?.warn(
        { err: err instanceof Error ? err.message : String(err) },
        "Invalid RATE_LIMIT_REDIS_URL; falling back to in-memory rate limiter",
      );
      return new InMemoryRateLimiter();
    }
  }

  logger?.warn(
    "Unsupported RATE_LIMIT_REDIS_URL scheme (expected https:// Upstash REST URL); falling back to in-memory rate limiter",
  );
  return new InMemoryRateLimiter();
}

export function extractClientIp(c: Context<AppBindings>): string {
  const forwarded = c.req.header("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = c.req.header("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

export interface RateLimitPolicy {
  name: string;
  limit: number;
  windowMs: number;
  keyGenerator?: (c: Context<AppBindings>) => string;
}

export const RATE_LIMIT_POLICIES = {
  PUBLIC_ENQUIRY: {
    name: "public_enquiry",
    limit: 5,
    windowMs: 15 * 60 * 1000,
  },
  PUBLIC_ENQUIRY_EMAIL: {
    name: "public_enquiry_email",
    limit: 3,
    windowMs: 60 * 60 * 1000,
  },
  AUTH_SENSITIVE: {
    name: "auth_sensitive",
    limit: 10,
    windowMs: 15 * 60 * 1000,
  },
  FORGOT_PASSWORD_EMAIL: {
    name: "forgot_password_email",
    limit: 5,
    windowMs: 15 * 60 * 1000,
  },
  EXPORTS: {
    name: "exports",
    limit: 10,
    windowMs: 60 * 60 * 1000,
  },
  GENERAL_API: {
    name: "general_api",
    limit: 120,
    windowMs: 60 * 1000,
    keyGenerator: (c: Context<AppBindings>) => {
      const userId = c.get("userId");
      if (userId) return `user:${userId}`;
      const auth = c.req.header("authorization");
      if (auth?.startsWith("Bearer ") && auth.length > 16) {
        const fp = createHash("sha256")
          .update(auth.slice(7))
          .digest("hex")
          .slice(0, 16);
        return `tok:${fp}`;
      }
      return `ip:${extractClientIp(c)}`;
    },
  },
} as const;

export async function enforceEmailRateLimit(
  store: RateLimiterStore,
  policy: RateLimitPolicy,
  email: string,
): Promise<RateLimitResult> {
  const normalized = email.trim().toLowerCase();
  const result = await store.consume(
    `${policy.name}:${normalized}`,
    policy.limit,
    policy.windowMs,
  );
  if (!result.allowed) {
    throw new AppError({
      code: ERROR_CODES.RATE_LIMIT_EXCEEDED,
      status: 429,
      message: "Too many requests for this email address. Please try again later.",
      details: { retryAfterSeconds: result.retryAfterSeconds },
    });
  }
  return result;
}

export function createRateLimitMiddleware(
  store: RateLimiterStore,
  policy: RateLimitPolicy,
): MiddlewareHandler<AppBindings> {
  return async (c, next) => {
    const scopeKey = policy.keyGenerator
      ? policy.keyGenerator(c)
      : (c.get("userId") ?? extractClientIp(c));
    const bucketKey = `${policy.name}:${scopeKey}`;

    const result = await store.consume(
      bucketKey,
      policy.limit,
      policy.windowMs,
    );

    c.header("X-RateLimit-Limit", String(result.limit));
    c.header("X-RateLimit-Remaining", String(result.remaining));
    c.header("X-RateLimit-Reset", String(result.resetEpochSeconds));

    if (!result.allowed) {
      c.header("Retry-After", String(result.retryAfterSeconds));
      throw new AppError({
        code: ERROR_CODES.RATE_LIMIT_EXCEEDED,
        status: 429,
        message: "Too many requests. Please wait before trying again.",
        details: { retryAfterSeconds: result.retryAfterSeconds },
      });
    }

    await next();
  };
}
