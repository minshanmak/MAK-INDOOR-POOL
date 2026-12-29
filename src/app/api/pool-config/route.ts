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

    const faqs = parseFaqItems(
      settings?.faqData,
      buildFaqTemplateParamsFromSettings(settings)
    );
    const siteMedia = parseSiteMedia(settings?.siteMediaData);

    return NextResponse.json(
      {
        maxCapacity: settings?.maxCapacity ?? 25,
        holdTtlMinutes: settings?.holdTtlMinutes ?? 15,
        defaultPublicRate: settings?.defaultPublicRate ?? 150,
        defaultFamilyBaseRate: settings?.defaultFamilyBaseRate ?? 1500,
        familyBaseGuests: settings?.familyBaseGuests ?? 12,
        familyExtraRate: settings?.familyExtraRate ?? 100,
        familyAdvanceAmount: settings?.familyAdvanceAmount ?? 750,
        openHour: settings?.openHour ?? 9,
        closeHour: settings?.closeHour ?? 23,
        publicEndHour: settings?.publicEndHour ?? 16,
        poolName: settings?.poolName || "M.A.K Indoor Pool",
        address: settings?.address || "Kalathingalpara, Moonniyur, Malappuram, Kerala",
        contactPhone: settings?.contactPhone || "+91 9947714716",
        contactEmail: settings?.contactEmail || "info@makindoorpool.com",
        maintenanceMode: settings?.maintenanceMode ?? false,
        maintenanceMessage: settings?.maintenanceMessage || null,
        cancellationCutoffHours: settings?.cancellationCutoffHours ?? 12,
        rescheduleCutoffHours: settings?.rescheduleCutoffHours ?? 6,
        receiptFooter: settings?.receiptFooter || null,
        faqs,
        siteMedia,
      },
      { headers: PUBLIC_CACHE_HEADERS }
    );
  } catch (err: any) {
    console.error("Error fetching pool config:", err);
    return NextResponse.json({
      maxCapacity: 25,
      holdTtlMinutes: 15,
      defaultPublicRate: 150,
      defaultFamilyBaseRate: 1500,
      familyBaseGuests: 12,
      familyExtraRate: 100,
      familyAdvanceAmount: 750,
      openHour: 9,
      closeHour: 23,
      publicEndHour: 16,
      poolName: "M.A.K Indoor Pool",
      address: "Kalathingalpara, Moonniyur, Malappuram, Kerala",
      contactPhone: "+91 9947714716",
      contactEmail: "info@makindoorpool.com",
      maintenanceMode: false,
      maintenanceMessage: null,
      cancellationCutoffHours: 12,
      rescheduleCutoffHours: 6,
      receiptFooter: null,
      faqs: getDefaultFaqs(),
      siteMedia: DEFAULT_SITE_MEDIA,
    });
  }
}
