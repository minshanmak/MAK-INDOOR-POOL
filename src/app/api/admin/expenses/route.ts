import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { getPoolDate } from "@/lib/timezone";
import { isValidIsoDate } from "@/lib/phone";
import { getSafeClientError } from "@/lib/api-error";

export const dynamic = "force-dynamic";

const EXPENSE_CATEGORIES = [
  "ELECTRICITY",
  "CHLORINE_CHEMICALS",
  "MAINTENANCE_REPAIRS",
  "WATER_BILL",
  "CLEANING_SUPPLIES",
  "STAFF_SALARY",
  "OTHER",
] as const;

const PAYMENT_METHODS = ["CASH", "UPI", "BANK_TRANSFER"] as const;

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (
    !hasPermission(user.role, user.permissions, PERMISSIONS.EXPENSES_VIEW) &&
    !hasPermission(user.role, user.permissions, PERMISSIONS.CLOSING_SUBMIT) &&
    !hasPermission(user.role, user.permissions, PERMISSIONS.REPORTS_VIEW)
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const startDate = searchParams.get("startDate");
  const endDate = searchParams.get("endDate");
  const category = searchParams.get("category");
  const drawerOnly = searchParams.get("drawerOnly") === "true";
  const search = searchParams.get("search")?.trim();

  const where: any = {};
  if (startDate || endDate) {
    where.expenseDate = {};
    if (startDate && isValidIsoDate(startDate)) where.expenseDate.gte = startDate;
    if (endDate && isValidIsoDate(endDate)) where.expenseDate.lte = endDate;
  }
  if (category && category !== "ALL") {
    where.category = category;
  }
  if (drawerOnly) {
    where.paidFromDrawer = true;
  }
  if (search) {
    where.OR = [
      { title: { contains: search, mode: "insensitive" } },
      { vendor: { contains: search, mode: "insensitive" } },
      { receiptRef: { contains: search, mode: "insensitive" } },
    ];
  }

  const [expenses, totalAgg, drawerAgg, groupedCategories] = await Promise.all([
    prisma.expense.findMany({
      where,
      include: { recordedByUser: { select: { name: true } } },
      orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
      take: 200,
    }),
    prisma.expense.aggregate({
      where,
      _sum: { amount: true },
    }),
    prisma.expense.aggregate({
      where: { ...where, paidFromDrawer: true },
      _sum: { amount: true },
    }),
    prisma.expense.groupBy({
      by: ["category"],
      where,
      _sum: { amount: true },
    }),
  ]);

  const totalAmount = Math.round((totalAgg._sum.amount || 0) * 100) / 100;
  const drawerOutflowTotal = Math.round((drawerAgg._sum.amount || 0) * 100) / 100;

  const byCategory: Record<string, number> = {};
  for (const g of groupedCategories) {
    byCategory[g.category] = Math.round((g._sum.amount || 0) * 100) / 100;
  }

  return NextResponse.json({
    expenses,
    totalAmount,
    drawerOutflowTotal,
    byCategory,
  });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (
    !hasPermission(user.role, user.permissions, PERMISSIONS.EXPENSES_MANAGE) &&
    !hasPermission(user.role, user.permissions, PERMISSIONS.CLOSING_SUBMIT)
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = await req.json();
    const expenseDate = String(body.expenseDate || getPoolDate()).trim();
    const category = EXPENSE_CATEGORIES.includes(body.category)
      ? body.category
      : "OTHER";
    const title = String(body.title || "").trim();
    const vendor = body.vendor ? String(body.vendor).trim().slice(0, 80) : null;
    const amount = Number(body.amount);
    const paymentMethod = PAYMENT_METHODS.includes(body.paymentMethod)
      ? body.paymentMethod
      : "CASH";
    const paidFromDrawer =
      Boolean(body.paidFromDrawer) &&
      (paymentMethod === "CASH" || paymentMethod === "UPI");
    const receiptRef = body.receiptRef ? String(body.receiptRef).trim().slice(0, 60) : null;
    const notes = body.notes ? String(body.notes).trim().slice(0, 300) : null;

    if (!isValidIsoDate(expenseDate)) {
      return NextResponse.json({ error: "Invalid expense date." }, { status: 400 });
    }
    if (!title || title.length > 100) {
      return NextResponse.json({ error: "Expense title is required." }, { status: 400 });
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json({ error: "Amount must be greater than zero." }, { status: 400 });
    }

    const isOwnerOrAdmin = user.role === "POOL_OWNER" || user.role === "SUPER_ADMIN";
    if (paidFromDrawer && !isOwnerOrAdmin) {
      const closing = await prisma.endOfDayClosing.findUnique({
        where: { date: expenseDate },
      });
      if (closing?.status === "REVIEWED") {
        return NextResponse.json(
          { error: `Daily closing for ${expenseDate} is already locked by the Owner.` },
          { status: 409 }
        );
      }
    }

    const roundedAmount = Math.round(amount * 100) / 100;
    const created = await prisma.$transaction(async (tx) => {
      const saved = await tx.expense.create({
        data: {
          expenseDate,
          category,
          title,
          vendor,
          amount: roundedAmount,
          paymentMethod,
          paidFromDrawer,
          receiptRef,
          notes,
          recordedByUserId: user.userId,
        },
        include: { recordedByUser: { select: { name: true } } },
      });

      await tx.auditLog.create({
        data: {
          entityType: "EXPENSE",
          entityId: saved.id,
          action: "CREATE",
          performedByUserId: user.userId,
          userRole: user.role,
          details: `Recorded ${category} expense '${title}' (₹${roundedAmount} via ${paymentMethod}${
            paidFromDrawer ? ", paid from counter drawer" : ""
          }) for ${expenseDate}.`,
        },
      });

      return saved;
    });

    return NextResponse.json({ success: true, expense: created });
  } catch (err: any) {
    return NextResponse.json(
      { error: getSafeClientError(err, "Failed to record expense.") },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const isOwnerOrAdmin = user.role === "POOL_OWNER" || user.role === "SUPER_ADMIN";
  if (!isOwnerOrAdmin) {
    return NextResponse.json(
      { error: "Forbidden: Only Pool Owners can delete expense records." },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Expense id is required." }, { status: 400 });
  }

  const existing = await prisma.expense.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Expense not found." }, { status: 404 });
  }

  if (existing.paidFromDrawer) {
    const closing = await prisma.endOfDayClosing.findUnique({
      where: { date: existing.expenseDate },
    });
    if (closing?.status === "REVIEWED") {
      return NextResponse.json(
        {
          error: `Daily closing for ${existing.expenseDate} is already locked by the Owner; drawer expenses cannot be deleted.`,
        },
        { status: 409 }
      );
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.expense.delete({ where: { id } });
    await tx.auditLog.create({
      data: {
        entityType: "EXPENSE",
        entityId: id,
        action: "DELETE",
        performedByUserId: user.userId,
        userRole: user.role,
        details: `Deleted ${existing.category} expense '${existing.title}' (₹${existing.amount}, ${existing.expenseDate}).`,
      },
    });
  });

  return NextResponse.json({ success: true });
}
