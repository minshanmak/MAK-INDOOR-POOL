import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { normalizeIndianPhone10 } from "@/lib/phone";

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const canViewPhones =
    hasPermission(user.role, user.permissions, PERMISSIONS.BOOKINGS_VIEW) ||
    hasPermission(user.role, user.permissions, PERMISSIONS.PAYMENTS_VIEW) ||
    hasPermission(user.role, user.permissions, PERMISSIONS.WALKIN_MANAGE);
  if (!canViewPhones) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = await req.json();
    const entityType = String(body?.entityType || "CUSTOMER").toUpperCase();
    const entityId = typeof body?.entityId === "string" && body.entityId.trim() ? body.entityId.trim() : "";
    const fallbackPhone = typeof body?.phone === "string" ? body.phone.trim() : "";

    let resolvedPhone = fallbackPhone;

    if (entityId) {
      if (entityType === "CUSTOMER") {
        const rec = await prisma.customer.findUnique({
          where: { id: entityId },
          select: { phone: true },
        });
        if (rec?.phone) resolvedPhone = rec.phone;
      } else if (entityType === "BOOKING") {
        const rec = await prisma.booking.findUnique({
          where: { id: entityId },
          select: { customerPhone: true },
        });
        if (rec?.customerPhone) resolvedPhone = rec.customerPhone;
      } else if (entityType === "PAYMENT") {
        const rec = await prisma.payment.findUnique({
          where: { id: entityId },
          select: {
            booking: { select: { customerPhone: true } },
            walkIn: { select: { customerPhone: true } },
            memberPass: { select: { customerPhone: true } },
          },
        });
        resolvedPhone =
          rec?.booking?.customerPhone ||
          rec?.walkIn?.customerPhone ||
          rec?.memberPass?.customerPhone ||
          resolvedPhone;
      } else if (entityType === "MEMBER_PASS") {
        const rec = await prisma.memberPass.findUnique({
          where: { id: entityId },
          select: { customerPhone: true },
        });
        if (rec?.customerPhone) resolvedPhone = rec.customerPhone;
      }
    }

    if (!resolvedPhone) {
      return NextResponse.json({ error: "Phone number not available." }, { status: 404 });
    }

    const norm = normalizeIndianPhone10(resolvedPhone);
    const displayPhone = norm || resolvedPhone;

    await prisma.auditLog
      .create({
        data: {
          entityType: ["CUSTOMER", "BOOKING", "PAYMENT", "MEMBER_PASS"].includes(entityType)
            ? entityType
            : "CUSTOMER",
          entityId: entityId || displayPhone,
          action: "REVEAL_PHONE",
          performedByUserId: user.userId,
          userRole: user.role,
          details: `Staff ${user.name} (${user.role}) revealed masked phone ending in ${displayPhone.slice(-4)}.`,
        },
      })
      .catch(() => {});

    return NextResponse.json({ phone: displayPhone });
  } catch (err) {
    console.error("Reveal phone error:", err);
    return NextResponse.json({ error: "Unable to reveal phone number." }, { status: 500 });
  }
}
