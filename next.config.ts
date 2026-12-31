import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";
import os from "node:os";

function getTraceIgnoreGlobs(): string[] {
  const globs = [
    "**/AppData/**",
    "**/Application Data/**",
    "**/Cookies/**",
    "**/Local Settings/**",
    "**/My Documents/**",
    "**/NetHood/**",
    "**/PrintHood/**",
    "**/Recent/**",
    "**/SendTo/**",
    "**/Start Menu/**",
    "**/Templates/**",
    "**/.codex/**",
    "**/.local/**",
  ];

  // Exclude the user home directory when the project lives outside it (e.g. D:\... on Windows)
  // so @vercel/nft never scans protected Windows profile junctions during `next build`.
  const homePosix = os.homedir().replace(/\\/g, "/").replace(/\/+$/, "");
  const cwdPosix = process.cwd().replace(/\\/g, "/").replace(/\/+$/, "");
  if (
    homePosix &&
    cwdPosix.toLowerCase() !== homePosix.toLowerCase() &&
    !cwdPosix.toLowerCase().startsWith(`${homePosix.toLowerCase()}/`)
  ) {
    globs.push(`${homePosix}/**`);
  }

  return globs;
}

export default function nextConfig(phase: string): NextConfig {
  const distDir =
    process.env.NEXT_DIST_DIR ||
    (phase === PHASE_DEVELOPMENT_SERVER ? ".next-dev" : undefined);
  const traceIgnoreGlobs = getTraceIgnoreGlobs();

  return {
    ...(process.env.NEXT_OUTPUT_STANDALONE === "1" ? { output: "standalone" as const } : {}),
    ...(distDir ? { distDir } : {}),
    outputFileTracingRoot: process.cwd(),
    outputFileTracingExcludes: {
      "*": traceIgnoreGlobs,
    },
    devIndicators: false,
    experimental: {
      middlewareClientMaxBodySize: "50mb",
    },
    images: {
      unoptimized: true,
    },
    serverExternalPackages: ["playwright-core", "sharp"],
    webpack(config, { isServer }) {
      if (isServer && Array.isArray(config.plugins)) {
        for (const plugin of config.plugins) {
          if (
            plugin &&
            plugin.constructor?.name === "TraceEntryPointsPlugin" &&
            Array.isArray(plugin.traceIgnores)
          ) {
            plugin.traceIgnores.push(...traceIgnoreGlobs);
          }
        }
      }
      return config;
    },
  };
}
