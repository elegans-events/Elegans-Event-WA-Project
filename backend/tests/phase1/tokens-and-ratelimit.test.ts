import { describe, expect, it } from "vitest";
import type { Context } from "hono";
import { extractClientIp } from "../../src/http/middleware/rate-limit.middleware.js";
import { InMemoryRateLimiter } from "../../src/infrastructure/security/rate-limiter.js";
import type { AppBindings } from "../../src/types.js";
import {
  canonicalRequestHash,
  generateInviteToken,
  hashInviteToken,
  timingSafeEqualHex,
} from "../../src/infrastructure/security/tokens.js";

describe("Phase 1 Cryptographic Tokens & Rate Limiter", () => {
  it("generates high-entropy URL-safe invite tokens and deterministic HMAC hashes", () => {
    const t1 = generateInviteToken();
    const t2 = generateInviteToken();
    expect(t1).not.toBe(t2);
    expect(t1.length).toBeGreaterThanOrEqual(40);

    const secret = "12345678901234567890123456789012";
    const h1 = hashInviteToken(t1, secret);
    const h1Again = hashInviteToken(t1, secret);
    const h2 = hashInviteToken(t2, secret);

    expect(h1).toHaveLength(64);
    expect(timingSafeEqualHex(h1, h1Again)).toBe(true);
    expect(timingSafeEqualHex(h1, h2)).toBe(false);
  });

  it("produces canonical SHA-256 request hashes independent of JSON key ordering", () => {
    const hashA = canonicalRequestHash({
      amount: 2500,
      meta: { note: "Deposit", method: "cash" },
    });
    const hashB = canonicalRequestHash({
      meta: { method: "cash", note: "Deposit" },
      amount: 2500,
    });
    const hashC = canonicalRequestHash({
      amount: 3000,
      meta: { note: "Deposit", method: "cash" },
    });

    expect(hashA).toBe(hashB);
    expect(hashA).not.toBe(hashC);
  });

  it("enforces sliding-window rate limits and computes Retry-After accurately", async () => {
    const limiter = new InMemoryRateLimiter();
    const r1 = await limiter.consume("auth:ip1", 2, 60_000);
    const r2 = await limiter.consume("auth:ip1", 2, 60_000);
    const r3 = await limiter.consume("auth:ip1", 2, 60_000);

    expect(r1.allowed).toBe(true);
    expect(r1.remaining).toBe(1);
    expect(r2.allowed).toBe(true);
    expect(r2.remaining).toBe(0);
    expect(r3.allowed).toBe(false);
    expect(r3.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });

  it("extracts rightmost untrusted hop from X-Forwarded-For to defeat IP spoofing", () => {
    const makeCtx = (headers: Record<string, string>) =>
      ({
        req: {
          header: (name: string) => headers[name.toLowerCase()],
        },
      }) as unknown as Context<AppBindings>;

    const spoofed = makeCtx({
      "x-forwarded-for": "1.2.3.4, 198.51.100.42",
      "x-real-ip": "198.51.100.42",
    });
    expect(extractClientIp(spoofed, 1)).toBe("198.51.100.42");
    expect(extractClientIp(spoofed, 0)).toBe("198.51.100.42");

    const noRealIp = makeCtx({
      "x-forwarded-for": "1.2.3.4",
    });
    expect(extractClientIp(noRealIp, 0)).toBe("unknown");
  });
});
