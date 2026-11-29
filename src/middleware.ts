import { NextRequest, NextResponse } from "next/server";
import { verifySessionToken } from "./lib/jwt";

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  // Allow login page and public assets
  if (pathname === "/admin/login") {
    return NextResponse.next();
  }

  // Server-side guard for all /admin/* UI pages
  if (pathname.startsWith("/admin")) {
    const token = req.cookies.get("mak_session")?.value;
    const session = token ? await verifySessionToken(token) : null;

    if (!session) {
      const loginUrl = req.nextUrl.clone();
      loginUrl.pathname = "/admin/login";
      loginUrl.searchParams.set("redirect", pathname + search);
      return NextResponse.redirect(loginUrl);
    }

    // Owner/SuperAdmin-only UI route guard
    const isOwnerOnlyPath =
      pathname.startsWith("/admin/staff") ||
      pathname.startsWith("/admin/settings") ||
      pathname.startsWith("/admin/audit-logs");

    if (
      isOwnerOnlyPath &&
      session.role !== "POOL_OWNER" &&
      session.role !== "SUPER_ADMIN"
    ) {
      const dashUrl = req.nextUrl.clone();
      dashUrl.pathname = "/admin";
      dashUrl.search = "";
      return NextResponse.redirect(dashUrl);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*"],
};
