import type { Logger } from "pino";
import type { AppEnv } from "../../env.js";

export type UpstashEnv = Pick<
  AppEnv,
  "UPSTASH_REDIS_REST_URL" | "UPSTASH_REDIS_REST_TOKEN" | "RATE_LIMIT_REDIS_URL"
>;

export interface UpstashConfig {
  restUrl: string;
  token: string | undefined;
}

export interface UpstashPipelineEntry {
  result?: unknown;
  error?: string;
}

export type UpstashConfigResolution =
  | { config: UpstashConfig; reason: "configured" }
  | {
      config: null;
      reason: "unconfigured" | "invalid_url" | "unsupported_scheme";
    };

export function resolveUpstashConfig(
  env: UpstashEnv,
  logger?: Logger,
): UpstashConfigResolution {
  if (env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN) {
    return {
      config: {
        restUrl: env.UPSTASH_REDIS_REST_URL.replace(/\/+$/, ""),
        token: env.UPSTASH_REDIS_REST_TOKEN,
      },
      reason: "configured",
    };
  }

  const rawUrl = env.RATE_LIMIT_REDIS_URL?.trim();
  if (!rawUrl) {
    return { config: null, reason: "unconfigured" };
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
      return {
        config: { restUrl: restUrl.replace(/\/+$/, ""), token },
        reason: "configured",
      };
    } catch (err) {
      logger?.warn(
        { err: err instanceof Error ? err.message : String(err) },
        "Invalid RATE_LIMIT_REDIS_URL; falling back to in-memory store",
      );
      return { config: null, reason: "invalid_url" };
    }
  }

  return { config: null, reason: "unsupported_scheme" };
}

export async function executeUpstashPipeline(
  config: UpstashConfig,
  commands: Array<Array<string | number>>,
  timeoutMs = 2000,
): Promise<UpstashPipelineEntry[]> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (config.token) {
    headers.Authorization = `Bearer ${config.token}`;
  }

  const response = await fetch(`${config.restUrl}/pipeline`, {
    method: "POST",
    headers,
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(timeoutMs),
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
