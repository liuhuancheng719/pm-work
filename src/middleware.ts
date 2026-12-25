import { NextResponse, type NextRequest } from "next/server";

export const config = {
  matcher: ["/api/:path*"],
};

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

function extractHostname(hostHeader: string): string {
  const trimmed = hostHeader.trim().toLowerCase();
  if (!trimmed) return "";
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    return end !== -1 ? trimmed.slice(0, end + 1) : trimmed;
  }
  return trimmed.split(":")[0] || "";
}

function isPreviewNavigation(req: NextRequest): boolean {
  if (req.method !== "GET") return false;
  if (req.headers.get("sec-fetch-mode") !== "navigate") return false;
  const { pathname } = req.nextUrl;
  return (
    pathname === "/api/workflow/flowchart" ||
    pathname === "/api/workflow/prototype"
  );
}

export function middleware(req: NextRequest) {
  const host = req.headers.get("host") || "";
  const hostname = extractHostname(host);
  if (!hostname || !LOOPBACK_HOSTS.has(hostname)) {
    return NextResponse.json(
      { error: "仅允许通过本机回环地址（127.0.0.1 / localhost）访问接口" },
      { status: 403 }
    );
  }

  const secFetchSite = req.headers.get("sec-fetch-site");
  if (
    secFetchSite &&
    secFetchSite !== "same-origin" &&
    secFetchSite !== "none" &&
    !isPreviewNavigation(req)
  ) {
    return NextResponse.json(
      { error: "禁止跨站或跨端口访问本地接口" },
      { status: 403 }
    );
  }

  const origin = req.headers.get("origin");
  if (origin) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) {
        return NextResponse.json(
          { error: "禁止跨源访问本地接口" },
          { status: 403 }
        );
      }
    } catch {
      return NextResponse.json(
        { error: "禁止跨源访问本地接口" },
        { status: 403 }
      );
    }
  } else {
    const referer = req.headers.get("referer");
    if (referer && !isPreviewNavigation(req)) {
      try {
        const refererHost = new URL(referer).host;
        if (refererHost !== host) {
          return NextResponse.json(
            { error: "禁止跨源引用访问本地接口" },
            { status: 403 }
          );
        }
      } catch {
        return NextResponse.json(
          { error: "禁止跨源引用访问本地接口" },
          { status: 403 }
        );
      }
    }
  }

  return NextResponse.next();
}
