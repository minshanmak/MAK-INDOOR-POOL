import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getPoolDate } from "@/lib/timezone";
import { normalizeIndianPhone10 } from "@/lib/phone";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { name, phone, message, category = "WEBSITE_ENQUIRY" } = body;

    if (
      typeof name !== "string" ||
      typeof phone !== "string" ||
      typeof message !== "string" ||
      !name.trim() ||
      !phone.trim() ||
      !message.trim()
    ) {
      return NextResponse.json(
        { error: "Name, mobile number, and message are required." },
        { status: 400 }
      );
    }

    const normPhone = normalizeIndianPhone10(phone);
    if (!normPhone) {
      return NextResponse.json(
        { error: "Please provide a valid 10-digit mobile number." },
        { status: 400 }
      );
    }

    const cleanDate = getPoolDate(new Date()).replace(/-/g, "");
    const ticketNumber = `ENQ-${cleanDate}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;

    const created = await prisma.complaint.create({
      data: {
        ticketNumber,
        category: String(category).slice(0, 40),
        customerName: name.trim().slice(0, 120),
        customerPhone: normPhone,
        description: message.trim().slice(0, 1500),
        status: "OPEN",
      },
    });

    return NextResponse.json({
      success: true,
      ticketNumber: created.ticketNumber,
      message: "Your enquiry has been recorded. Our team will reach out shortly.",
    });
  } catch (err: any) {
    console.error("Public contact submission error:", err);
    return NextResponse.json(
      { error: "Unable to submit your enquiry right now. Please call us directly." },
      { status: 500 }
    );
  }
}
