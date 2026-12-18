import type { MiddlewareHandler } from "hono";
import type { AppBindings } from "../../types.js";

export function createSecurityHeadersMiddleware(
  isProduction = false,
): MiddlewareHandler<AppBindings> {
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
    if (isProduction) {
      c.header(
        "Strict-Transport-Security",
        "max-age=31536000; includeSubDomains",
      );
    }
    if (c.req.path === "/docs") {
      c.header(
        "Content-Security-Policy",
        "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; font-src 'self' https://cdn.jsdelivr.net https://fonts.scalar.com data:; img-src 'self' data: https:; connect-src 'self'; frame-ancestors 'none'",
      );
    } else {
      c.header(
        "Content-Security-Policy",
        "default-src 'none'; frame-ancestors 'none'",
      );
    }
    if (
      c.req.path.startsWith("/api/") ||
      c.req.path === "/health" ||
      c.req.path === "/ready"
    ) {
      c.header("Cache-Control", "no-store");
    }
  };
}
