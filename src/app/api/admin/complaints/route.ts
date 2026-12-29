import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { getPoolDate } from "@/lib/timezone";
import { normalizeIndianPhone10 } from "@/lib/phone";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(user.role, user.permissions, PERMISSIONS.COMPLAINTS_MANAGE)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const [complaints, feedbacks] = await Promise.all([
    prisma.complaint.findMany({
      orderBy: { createdAt: "desc" },
      include: { assignedUser: { select: { name: true } } },
      take: 250,
    }),
    prisma.customerFeedback.findMany({
      orderBy: { createdAt: "desc" },
      take: 250,
    }),
  ]);

  return NextResponse.json({
    complaints,
    feedbacks,
  });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(user.role, user.permissions, PERMISSIONS.COMPLAINTS_MANAGE)) {
    return NextResponse.json(
      { error: "Forbidden: You lack permission to manage complaints and feedback." },
      { status: 403 }
    );
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }
  const { action } = body;

  if (action === "CREATE_COMPLAINT") {
    const { category, description, customerName, customerPhone } = body;
    if (!category || !description || !String(description).trim() || !customerName || !String(customerName).trim() || !customerPhone) {
      return NextResponse.json(
        { error: "Category, description, customer name and phone are required." },
        { status: 400 }
      );
    }
    if (String(description).trim().length > 1000) {
      return NextResponse.json(
        { error: "Description cannot exceed 1000 characters." },
        { status: 400 }
      );
    }

    const normPhone = normalizeIndianPhone10(customerPhone);
    if (!normPhone) {
      return NextResponse.json(
        { error: "Please enter a valid 10-digit mobile number." },
        { status: 400 }
      );
    }

    const todayClean = getPoolDate().replace(/-/g, "");
    const ticketNumber = `CMP-${todayClean}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;

    const complaint = await prisma.complaint.create({
      data: {
        ticketNumber,
        category: String(category).trim(),
        description: String(description).trim(),
        customerName: String(customerName).trim(),
        customerPhone: normPhone,
        status: "OPEN",
        assignedUserId: user.userId,
      },
    });

    await prisma.auditLog.create({
      data: {
        entityType: "COMPLAINT",
        entityId: complaint.id,
        action: "CREATE",
        performedByUserId: user.userId,
        userRole: user.role,
        details: `Logged complaint ${ticketNumber} (${complaint.category}) for ${complaint.customerName}`,
      },
    });

    return NextResponse.json({ success: true, complaint });
  }

  if (action === "RESOLVE_COMPLAINT") {
    const { complaintId, resolution, status = "RESOLVED" } = body;
    if (!complaintId) {
      return NextResponse.json({ error: "complaintId is required." }, { status: 400 });
    }
    const allowedStatuses = ["OPEN", "UNDER_INVESTIGATION", "RESOLVED", "DISMISSED"];
    if (!allowedStatuses.includes(status)) {
      return NextResponse.json({ error: "Invalid complaint status." }, { status: 400 });
    }

    const existingComplaint = await prisma.complaint.findUnique({ where: { id: complaintId } });
    if (!existingComplaint) {
      return NextResponse.json({ error: "Complaint ticket not found." }, { status: 404 });
    }

    const updated = await prisma.complaint.update({
      where: { id: complaintId },
      data: {
        status,
        resolution: resolution ? String(resolution).trim() : null,
        resolvedAt: status === "RESOLVED" || status === "DISMISSED" ? new Date() : null,
      },
    });

    await prisma.auditLog.create({
      data: {
        entityType: "COMPLAINT",
        entityId: updated.id,
        action: "UPDATE",
        performedByUserId: user.userId,
        userRole: user.role,
        details: `Updated complaint ${updated.ticketNumber} status to ${status}`,
      },
    });

    return NextResponse.json({ success: true, complaint: updated });
  }

  if (action === "APPROVE_FEEDBACK") {
    if (user.role !== "POOL_OWNER" && user.role !== "SUPER_ADMIN") {
      return NextResponse.json(
        { error: "Forbidden: Only owner can approve feedback for public display." },
        { status: 403 }
      );
    }
    const { feedbackId, isApproved } = body;
    if (!feedbackId) {
      return NextResponse.json({ error: "feedbackId is required." }, { status: 400 });
    }

    const existingFeedback = await prisma.customerFeedback.findUnique({ where: { id: feedbackId } });
    if (!existingFeedback) {
      return NextResponse.json({ error: "Feedback item not found." }, { status: 404 });
    }

    const updated = await prisma.customerFeedback.update({
      where: { id: feedbackId },
      data: { isApprovedForPublic: Boolean(isApproved) },
    });

    await prisma.auditLog.create({
      data: {
        entityType: "FEEDBACK",
        entityId: updated.id,
        action: updated.isApprovedForPublic ? "APPROVE" : "UPDATE",
        performedByUserId: user.userId,
        userRole: user.role,
        details: `${updated.isApprovedForPublic ? "Approved" : "Unpublished"} customer review from ${updated.customerName}`,
      },
    });

    return NextResponse.json({ success: true, feedback: updated });
  }

  return NextResponse.json({ error: "Invalid action." }, { status: 400 });
}
