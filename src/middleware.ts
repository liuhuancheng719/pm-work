import { NextResponse, type NextRequest } from "next/server";

export const config = {
  matcher: ["/api/:path*"],
};

export function middleware(req: NextRequest) {
  const secFetchSite = req.headers.get("sec-fetch-site");
  if (secFetchSite === "cross-site") {
    return NextResponse.json(
      { error: "禁止跨站访问本地接口" },
      { status: 403 }
    );
  }

  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (origin && host) {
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
  }

  return NextResponse.next();
}
