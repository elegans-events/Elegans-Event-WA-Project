import type { MiddlewareHandler } from "hono";
import type { AppBindings } from "../types.js";

export function createSecurityHeadersMiddleware(): MiddlewareHandler<AppBindings> {
  return async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "strict-origin-when-cross-origin");
    c.header(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=()",
    );
    c.header("X-DNS-Prefetch-Control", "off");
    if (c.req.path.startsWith("/api/") || c.req.path === "/health" || c.req.path === "/ready") {
      c.header("Cache-Control", "no-store");
    }
  };
}
