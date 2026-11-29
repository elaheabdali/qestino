import createNextIntlPlugin from "next-intl/plugin";
import type { NextConfig } from "next";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

/**
 * Security headers (Phase 9), applied to every response.
 *
 * CSP notes — the policy is as tight as the app allows today:
 *  - script-src keeps 'unsafe-inline': the App Router streams inline
 *    bootstrap/RSC payloads, and nonce-based CSP needs per-request
 *    middleware wiring that this app does not have yet. The trade-off
 *    is documented rather than hidden; every OTHER directive is
 *    locked down (no framing, form-action/base-uri pinned to self).
 *  - style-src allows 'unsafe-inline' (Tailwind/Motion inline styles)
 *    and fonts.googleapis.com (the font stylesheet); font files come
 *    from fonts.gstatic.com.
 *  - img-src allows images.unsplash.com (product photos, Phase 8)
 *    plus data:/blob: for the document-upload previews.
 *  - connect-src 'self' covers the API and the notifications SSE
 *    stream (same origin).
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://images.unsplash.com",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "X-Frame-Options", value: "DENY" },
];

const nextConfig: NextConfig = {
  images: {
    // Product photos are hosted on Unsplash (Phase 8). The CSP above
    // also allows that host; remotePatterns remains the next/image gate.
    remotePatterns: [{ protocol: "https", hostname: "images.unsplash.com" }],
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default withNextIntl(nextConfig);
