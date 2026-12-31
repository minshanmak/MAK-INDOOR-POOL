import { NextResponse } from "next/server";
import { POOL_SETTING_CORE_SELECT, prisma } from "@/lib/prisma";
import {
  buildFaqTemplateParamsFromSettings,
  getDefaultFaqs,
  parseFaqItems,
} from "@/lib/default-faqs";
import { DEFAULT_SITE_MEDIA, parseSiteMedia } from "@/lib/site-media";

export const dynamic = "force-dynamic";

const PUBLIC_CACHE_HEADERS = {
  "Cache-Control": "public, max-age=15, s-maxage=30, stale-while-revalidate=120",
};

export async function GET() {
  try {
    const settings = await prisma.poolSetting.findUnique({
      where: { id: "singleton_settings" },
      select: {
        ...POOL_SETTING_CORE_SELECT,
        faqData: true,
        siteMediaData: true,
      },
    });

    if (!settings) {
      return NextResponse.json(
        { error: "Pool pricing and configuration settings are not initialized." },
        { status: 503 }
      );
    }

    const faqs = parseFaqItems(
      settings.faqData,
      buildFaqTemplateParamsFromSettings(settings)
    );
    const siteMedia = parseSiteMedia(settings.siteMediaData);

    return NextResponse.json(
      {
        maxCapacity: settings.maxCapacity,
        holdTtlMinutes: settings.holdTtlMinutes,
        defaultPublicRate: settings.defaultPublicRate,
        defaultFamilyBaseRate: settings.defaultFamilyBaseRate,
        familyBaseGuests: settings.familyBaseGuests,
        familyExtraRate: settings.familyExtraRate,
        familyAdvanceAmount: settings.familyAdvanceAmount,
        openHour: settings.openHour,
        closeHour: settings.closeHour,
        publicEndHour: settings.publicEndHour,
        poolName: settings.poolName,
        address: settings.address,
        contactPhone: settings.contactPhone,
        contactEmail: settings.contactEmail,
        maintenanceMode: settings.maintenanceMode,
        maintenanceMessage: settings.maintenanceMessage || null,
        cancellationCutoffHours: settings.cancellationCutoffHours,
        rescheduleCutoffHours: settings.rescheduleCutoffHours,
        receiptFooter: settings.receiptFooter || null,
        faqs,
        siteMedia,
      },
      { headers: PUBLIC_CACHE_HEADERS }
    );
  } catch (err: any) {
    console.error("Error fetching pool config:", err);
    return NextResponse.json(
      { error: "Pool pricing and configuration are temporarily unavailable. Please retry." },
      { status: 503 }
    );
  }
}
