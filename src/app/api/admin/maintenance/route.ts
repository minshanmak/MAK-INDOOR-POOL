import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { getPoolDate, getPoolTime } from "@/lib/timezone";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(user.role, user.permissions, PERMISSIONS.MAINTENANCE_VIEW)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const [readings, checklists, issues] = await Promise.all([
    prisma.waterReading.findMany({
      orderBy: { createdAt: "desc" },
      take: 20,
      include: { staffUser: { select: { name: true } } },
    }),
    prisma.maintenanceChecklist.findMany({
      orderBy: { createdAt: "desc" },
      take: 14,
      include: { staffUser: { select: { name: true } } },
    }),
    prisma.maintenanceIssue.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        reportedByUser: { select: { name: true } },
        resolvedByUser: { select: { name: true } },
      },
    }),
  ]);

  return NextResponse.json({
    readings,
    checklists,
    issues,
  });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!hasPermission(user.role, user.permissions, PERMISSIONS.MAINTENANCE_LOG)) {
    return NextResponse.json(
      { error: "Forbidden: You lack maintenance logging permission." },
      { status: 403 }
    );
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }
  const { type } = body;

  const todayStr = getPoolDate();
  const timeStr = getPoolTime();

  // 1. WATER READING
  if (type === "WATER_READING") {
    const {
      chlorinePpm,
      phLevel,
      waterClarity = "CLEAR",
      temperatureC,
      remarks,
    } = body;
    const cl = Number(chlorinePpm);
    const ph = Number(phLevel);
    const temp =
      temperatureC !== undefined && temperatureC !== null && temperatureC !== ""
        ? Number(temperatureC)
        : null;

    if (!Number.isFinite(cl) || cl < 0 || cl > 20) {
      return NextResponse.json(
        { error: "Chlorine level must be a valid number between 0 and 20 ppm." },
        { status: 400 }
      );
    }
    if (!Number.isFinite(ph) || ph < 0 || ph > 14) {
      return NextResponse.json(
        { error: "pH level must be a valid number between 0.0 and 14.0." },
        { status: 400 }
      );
    }

    // Unified standard pool chemistry status thresholds (Ideal: 1.5-3.0 ppm Cl, 7.2-7.6 pH)
    let status = "OPTIMAL";
    if (
      cl < 1.5 ||
      cl > 3.0 ||
      ph < 7.2 ||
      ph > 7.6 ||
      waterClarity === "SLIGHTLY_HAZY" ||
      waterClarity === "HAZY"
    ) {
      status = "WARNING";
    }
    if (
      cl < 0.8 ||
      cl > 4.5 ||
      ph < 6.8 ||
      ph > 8.0 ||
      waterClarity === "TURBID"
    ) {
      status = "CRITICAL";
    }

    const reading = await prisma.$transaction(async (tx) => {
      const created = await tx.waterReading.create({
        data: {
          date: todayStr,
          time: timeStr,
          chlorinePpm: cl,
          phLevel: ph,
          waterClarity,
          temperatureC: temp !== null && Number.isFinite(temp) ? temp : null,
          status,
          remarks: remarks ? String(remarks).trim() : null,
          staffUserId: user.userId,
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: "MAINTENANCE",
          entityId: created.id,
          action: "CREATE",
          performedByUserId: user.userId,
          userRole: user.role,
          details: `Logged water chemistry: Chlorine ${cl} ppm, pH ${ph}, Clarity ${waterClarity} (${status}).`,
        },
      });
      return created;
    });

    return NextResponse.json({ success: true, reading });
  }

  // 2. CHECKLIST
  if (type === "CHECKLIST") {
    const {
      shift = "MORNING",
      poolCleaned = false,
      surroundingsCleaned = false,
      deckSanitized = false,
      skimmerCleaned = false,
      filtersChecked = false,
      safetyGearChecked = false,
      notes,
    } = body;

    const cleanShift = shift === "EVENING" ? "EVENING" : "MORNING";

    const checklist = await prisma.$transaction(async (tx) => {
      const created = await tx.maintenanceChecklist.create({
        data: {
          date: todayStr,
          shift: cleanShift,
          poolCleaned: Boolean(poolCleaned),
          surroundingsCleaned: Boolean(surroundingsCleaned),
          deckSanitized: Boolean(deckSanitized),
          skimmerCleaned: Boolean(skimmerCleaned),
          filtersChecked: Boolean(filtersChecked),
          safetyGearChecked: Boolean(safetyGearChecked),
          notes: notes ? String(notes).trim() : null,
          staffUserId: user.userId,
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: "MAINTENANCE",
          entityId: created.id,
          action: "CREATE",
          performedByUserId: user.userId,
          userRole: user.role,
          details: `Submitted ${cleanShift} safety checklist (Pool: ${Boolean(poolCleaned)}, Filters: ${Boolean(filtersChecked)}, Safety: ${Boolean(safetyGearChecked)}).`,
        },
      });
      return created;
    });

    return NextResponse.json({ success: true, checklist });
  }

  // 3. REPORT ISSUE
  if (type === "REPORT_ISSUE") {
    const { title, description, severity = "MEDIUM" } = body;
    if (!title || !String(title).trim() || !description || !String(description).trim()) {
      return NextResponse.json(
        { error: "Title and description are required." },
        { status: 400 }
      );
    }

    const allowedSeverities = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
    const cleanSeverity = allowedSeverities.includes(severity) ? severity : "MEDIUM";

    const issue = await prisma.$transaction(async (tx) => {
      const created = await tx.maintenanceIssue.create({
        data: {
          title: String(title).trim(),
          description: String(description).trim(),
          severity: cleanSeverity,
          status: "OPEN",
          reportedByUserId: user.userId,
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: "MAINTENANCE",
          entityId: created.id,
          action: "CREATE",
          performedByUserId: user.userId,
          userRole: user.role,
          details: `Reported ${cleanSeverity} facility issue: ${created.title}`,
        },
      });
      return created;
    });

    return NextResponse.json({ success: true, issue });
  }

  // 4. RESOLVE ISSUE
  if (type === "RESOLVE_ISSUE") {
    const { issueId, resolutionNotes } = body;
    if (!issueId) {
      return NextResponse.json({ error: "issueId is required." }, { status: 400 });
    }

    const existing = await prisma.maintenanceIssue.findUnique({ where: { id: issueId } });
    if (!existing) {
      return NextResponse.json({ error: "Maintenance issue not found." }, { status: 404 });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.maintenanceIssue.update({
        where: { id: issueId },
        data: {
          status: "RESOLVED",
          resolvedByUserId: user.userId,
          resolutionNotes: resolutionNotes ? String(resolutionNotes).trim() : null,
          resolvedAt: new Date(),
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: "MAINTENANCE",
          entityId: saved.id,
          action: "UPDATE",
          performedByUserId: user.userId,
          userRole: user.role,
          details: `Resolved maintenance issue: ${saved.title}`,
        },
      });
      return saved;
    });

    return NextResponse.json({ success: true, issue: updated });
  }

  return NextResponse.json({ error: "Invalid maintenance type." }, { status: 400 });
}
