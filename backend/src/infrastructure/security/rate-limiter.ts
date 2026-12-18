import type { Logger } from "pino";
import type {
  RateLimiterStore,
  RateLimitResult,
} from "../../application/ports/rate-limit.port.js";
import type { AppEnv } from "../../env.js";
import {
  executeUpstashPipeline,
  resolveUpstashConfig,
  type UpstashConfig,
} from "../redis/upstash-rest.js";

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

export class UpstashRedisRateLimiter implements RateLimiterStore {
  private readonly config: UpstashConfig;
  private readonly logger: Logger | undefined;
  private readonly fallback: RateLimiterStore;

  constructor(options: {
    restUrl: string;
    token?: string | undefined;
    logger?: Logger | undefined;
    fallback?: RateLimiterStore | undefined;
  }) {
    this.config = {
      restUrl: options.restUrl.replace(/\/+$/, ""),
      token: options.token,
    };
    this.logger = options.logger;
    this.fallback = options.fallback ?? new InMemoryRateLimiter();
  }

  public async consume(
    key: string,
    limit: number,
    windowMs: number,
  ): Promise<RateLimitResult> {
    const redisKey = `ratelimit:${key}`;
    try {
      const results = await executeUpstashPipeline(this.config, [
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
        await executeUpstashPipeline(this.config, [["PEXPIRE", redisKey, windowMs]]);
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
  const resolution = resolveUpstashConfig(env, logger);
  if (resolution.config) {
    return new UpstashRedisRateLimiter({
      restUrl: resolution.config.restUrl,
      token: resolution.config.token,
      logger,
    });
  }

  if (resolution.reason === "unsupported_scheme") {
    logger?.warn(
      "Unsupported RATE_LIMIT_REDIS_URL scheme (expected https:// Upstash REST URL); falling back to in-memory rate limiter",
    );
  } else if (
    resolution.reason === "unconfigured" &&
    env.NODE_ENV === "production"
  ) {
    logger?.warn(
      "No distributed Redis rate limiter configured in production (set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN); falling back to process-local InMemoryRateLimiter",
    );
  }

  return new InMemoryRateLimiter();
}
