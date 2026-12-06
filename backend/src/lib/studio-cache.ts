import type { CurrencyCode } from "@elegans/shared";

export interface CachedStudioSettings {
  studioName: string;
  studioVersion: string;
  officeLabel: string;
  defaultCurrency: CurrencyCode;
  timezone: string;
}

const STUDIO_CACHE_TTL_MS = 60_000;
const studioCache = new Map<
  string,
  { value: CachedStudioSettings; expiresAt: number }
>();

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
