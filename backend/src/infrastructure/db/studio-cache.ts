import type { CurrencyCode } from "@elegans/shared";
import type { Logger } from "pino";
import {
  executeUpstashPipeline,
  resolveUpstashConfig,
  type UpstashEnv,
} from "../redis/upstash-rest.js";

export interface CachedStudioSettings {
  studioName: string;
  studioVersion: string;
  officeLabel: string;
  defaultCurrency: CurrencyCode;
  timezone: string;
}

const STUDIO_CACHE_TTL_MS = 60_000;
const STUDIO_CACHE_TTL_SECONDS = 60;
const studioCache = new Map<
  string,
  { value: CachedStudioSettings; expiresAt: number }
>();

function toRedisKey(cacheKey: string): string {
  return `studio_settings:${cacheKey}`;
}

export function getCachedStudioSettings(
  cacheKey: string,
): CachedStudioSettings | null {
  const entry = studioCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    studioCache.delete(cacheKey);
    return null;
  }
  return entry.value;
}

export function setCachedStudioSettings(
  cacheKey: string,
  value: CachedStudioSettings,
): void {
  studioCache.set(cacheKey, {
    value,
    expiresAt: Date.now() + STUDIO_CACHE_TTL_MS,
  });
}

export function invalidateStudioSettingsCache(cacheKey?: string): void {
  if (cacheKey) {
    studioCache.delete(cacheKey);
    return;
  }
  studioCache.clear();
}

export async function getDistributedStudioSettings(
  cacheKey: string,
  env: UpstashEnv,
  logger?: Logger,
): Promise<CachedStudioSettings | null> {
  const { config } = resolveUpstashConfig(env, logger);
  if (!config) {
    return getCachedStudioSettings(cacheKey);
  }

  try {
    const [entry] = await executeUpstashPipeline(config, [
      ["GET", toRedisKey(cacheKey)],
    ]);
    if (entry?.error) {
      throw new Error(entry.error);
    }
    if (typeof entry?.result === "string") {
      const parsed = JSON.parse(entry.result) as CachedStudioSettings;
      setCachedStudioSettings(cacheKey, parsed);
      return parsed;
    }
    studioCache.delete(cacheKey);
    return null;
  } catch (err) {
    logger?.warn(
      { err: err instanceof Error ? err.message : String(err) },
      "Distributed studio cache read failed; falling back to local cache",
    );
    return getCachedStudioSettings(cacheKey);
  }
}

export async function setDistributedStudioSettings(
  cacheKey: string,
  value: CachedStudioSettings,
  env: UpstashEnv,
  logger?: Logger,
): Promise<void> {
  setCachedStudioSettings(cacheKey, value);
  const { config } = resolveUpstashConfig(env, logger);
  if (!config) return;

  try {
    const [entry] = await executeUpstashPipeline(config, [
      ["SET", toRedisKey(cacheKey), JSON.stringify(value), "EX", STUDIO_CACHE_TTL_SECONDS],
    ]);
    if (entry?.error) {
      throw new Error(entry.error);
    }
  } catch (err) {
    logger?.warn(
      { err: err instanceof Error ? err.message : String(err) },
      "Distributed studio cache write failed; local cache updated",
    );
  }
}

export async function invalidateDistributedStudioSettingsCache(
  cacheKey: string,
  env: UpstashEnv,
  logger?: Logger,
): Promise<void> {
  invalidateStudioSettingsCache(cacheKey);
  const { config } = resolveUpstashConfig(env, logger);
  if (!config) return;

  try {
    const [entry] = await executeUpstashPipeline(config, [
      ["DEL", toRedisKey(cacheKey)],
    ]);
    if (entry?.error) {
      throw new Error(entry.error);
    }
  } catch (err) {
    logger?.warn(
      { err: err instanceof Error ? err.message : String(err) },
      "Distributed studio cache invalidation failed; local cache cleared",
    );
  }
}
