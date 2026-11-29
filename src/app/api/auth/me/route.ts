import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { parseUserPermissions } from "@/lib/permissions";

export async function GET() {
  const session = await getCurrentUser();
  if (!session) {
    const response = NextResponse.json({ authenticated: false }, { status: 401 });
    response.cookies.set("mak_session", "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
    return response;
  }

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      role: true,
      status: true,
      permissions: true,
    },
  });

  if (!user || user.status !== "ACTIVE") {
    const response = NextResponse.json(
      { authenticated: false, error: "Account inactive" },
      { status: 403 }
    );
    response.cookies.set("mak_session", "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
    return response;
  }

  return NextResponse.json({
    authenticated: true,
    user: {
      ...user,
      permissions: parseUserPermissions(user.permissions),
    },
  });
}
