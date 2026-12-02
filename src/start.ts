import { createStart, createMiddleware } from "@tanstack/react-start";

import { renderErrorPage } from "./lib/error-page";

// ─── Server-side sliding-window rate limiter ─────────────────────────────────
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 180;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function getClientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  if (rateBuckets.size > 5_000) {
    for (const [k, v] of rateBuckets.entries()) {
      if (v.resetAt <= now) rateBuckets.delete(k);
    }
  }

  const existing = rateBuckets.get(ip);
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return { allowed: true, retryAfterSec: 0 };
  }

  existing.count += 1;
  if (existing.count > RATE_MAX_REQUESTS) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function isSameOriginMutation(request: Request): boolean {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return true;
  }

  const origin = request.headers.get("origin");
  if (!origin) return true; // non-browser / same-origin form submit without Origin

  try {
    const reqUrl = new URL(request.url);
    const proto =
      request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
      reqUrl.protocol.replace(":", "");
    const host =
      request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
      request.headers.get("host") ||
      reqUrl.host;
    const expectedOrigin = `${proto}://${host}`;
    return origin === expectedOrigin || origin === reqUrl.origin;
  } catch {
    return false;
  }
}

function applySecurityHeaders(headers: Headers, requestUrl: string): void {
  const isHttps = requestUrl.startsWith("https://");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set("Vary", "Origin");
  if (isHttps) {
    headers.set(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains",
    );
  }
  if (!headers.has("Content-Security-Policy")) {
    headers.set(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: blob: https://*.supabase.co",
        "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
        "frame-src 'self' blob:",
        "frame-ancestors 'none'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join("; "),
    );
  }
}

const securityMiddleware = createMiddleware().server(async ({ request, next }) => {
  // 1. Cross-origin CORS guard on mutating requests
  if (!isSameOriginMutation(request)) {
    const headers = new Headers({ "content-type": "text/plain; charset=utf-8" });
    applySecurityHeaders(headers, request.url);
    return new Response("Forbidden cross-origin request", { status: 403, headers });
  }

  // 2. Per-IP sliding-window rate limit
  const rl = checkRateLimit(getClientIp(request));
  if (!rl.allowed) {
    const headers = new Headers({
      "content-type": "text/plain; charset=utf-8",
      "Retry-After": String(rl.retryAfterSec),
    });
    applySecurityHeaders(headers, request.url);
    return new Response("Too many requests. Please slow down.", {
      status: 429,
      headers,
    });
  }

  try {
    const result = await next();
    const securedHeaders = new Headers(result.response.headers);
    applySecurityHeaders(securedHeaders, request.url);
    return {
      ...result,
      response: new Response(result.response.body, {
        status: result.response.status,
        statusText: result.response.statusText,
        headers: securedHeaders,
      }),
    };
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error(error);
    const headers = new Headers({ "content-type": "text/html; charset=utf-8" });
    applySecurityHeaders(headers, request.url);
    return new Response(renderErrorPage(), { status: 500, headers });
  }
});

export const startInstance = createStart(() => ({
  requestMiddleware: [securityMiddleware],
}));
