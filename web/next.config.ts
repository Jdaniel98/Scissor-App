import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

// FastAPI serves the static export from web/out in production. During `next dev`, the API
// and the sign-in routes are proxied to a local FastAPI on :8000 instead.
const API = process.env.SCISSOR_API ?? "http://127.0.0.1:8000";

export default function config(phase: string): NextConfig {
  if (phase === PHASE_DEVELOPMENT_SERVER) {
    return {
      async rewrites() {
        return {
          // Like FastAPI in production: one page answers every /links/<code>.
          beforeFiles: [{ source: "/links/:code((?!_$)[^/.]+)", destination: "/links/_" }],
          afterFiles: ["/api/:path*", "/auth/:path*", "/login", "/docs", "/openapi.json"].map(
            (source) => ({ source, destination: `${API}${source}` }),
          ),
          fallback: [],
        };
      },
    };
  }
  return {
    output: "export",
    images: { unoptimized: true },
    poweredByHeader: false,
  };
}
