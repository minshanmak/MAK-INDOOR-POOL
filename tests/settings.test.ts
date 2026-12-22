import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import {
  DEFAULT_FACILITY_BRANDING,
  getGatewayDiagnostics,
  getSettingsValidationMap,
  isValidContactEmail,
  isValidContactPhone,
  isValidGalleryImageUrl,
  toTelHref,
  toWhatsAppHref,
  validateSettingsPayload,
} from "@/lib/settings-validation";
import {
  calculatePrivateOverstay,
  calculatePublicOverstay,
  resolvePricingConfig,
} from "@/lib/pricing";
import { parseFaqItems, validateFaqListPayload } from "@/lib/default-faqs";
import {
  DEFAULT_SITE_MEDIA,
  getYouTubeEmbedUrl,
  parseSiteMedia,
  validateSiteMediaPayload,
} from "@/lib/site-media";

const mockGetCurrentUser = vi.fn();

vi.mock("@/lib/session", () => ({
  getCurrentUser: () => mockGetCurrentUser(),
}));

describe("System Settings Validation & Diagnostics", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("validates healthy settings payloads and detects changed fields", () => {
    const existing = {
      poolName: "M.A.K Indoor Pool",
      address: "Moonniyur, Malappuram",
      contactPhone: "+91 99477 14716",
      contactEmail: "info@makindoorpool.com",
      openHour: 9,
      publicEndHour: 16,
      closeHour: 23,
      maxCapacity: 25,
      defaultPublicRate: 150,
      defaultFamilyBaseRate: 1500,
      familyBaseGuests: 12,
      familyExtraRate: 100,
      familyAdvanceAmount: 750,
      holdTtlMinutes: 15,
      cancellationCutoffHours: 12,
      rescheduleCutoffHours: 6,
      maintenanceMode: false,
      maintenanceMessage: null,
      receiptFooter: null,
      galleryData: "[]",
    };

    const res = validateSettingsPayload(
      {
        ...existing,
        defaultPublicRate: 180,
        receiptFooter: "Shower required before swimming.",
      },
      existing
    );

    expect(res.error).toBeUndefined();
    expect(res.data?.defaultPublicRate).toBe(180);
    expect(res.data?.receiptFooter).toBe("Shower required before swimming.");
    expect(res.changedFields).toEqual(["defaultPublicRate", "receiptFooter"]);
  });

  it("rejects advance above family base rate, family guests over capacity, and invalid cutoff window", () => {
    const advErr = validateSettingsPayload({
      defaultFamilyBaseRate: 1200,
      familyAdvanceAmount: 1500,
    });
    expect(advErr.error).toMatch(/advance/i);

    const capErr = validateSettingsPayload({
      maxCapacity: 10,
      familyBaseGuests: 12,
    });
    expect(capErr.error).toMatch(/capacity/i);

    const cutoffErr = validateSettingsPayload({
      cancellationCutoffHours: 4,
      rescheduleCutoffHours: 8,
    });
    expect(cutoffErr.error).toMatch(/reschedule/i);

    const emailErr = validateSettingsPayload({
      contactEmail: "not-an-email",
    });
    expect(emailErr.error).toMatch(/email/i);
  });

  it("validates maintenanceMode message length and requires notice when enabled", () => {
    const emptyErr = validateSettingsPayload({
      maintenanceMode: true,
      maintenanceMessage: "   ",
    });
    expect(emptyErr.error).toMatch(/at least 5 characters/i);

    const shortErr = validateSettingsPayload({
      maintenanceMode: true,
      maintenanceMessage: "fix",
    });
    expect(shortErr.error).toMatch(/at least 5 characters/i);

    const tooLongErr = validateSettingsPayload({
      maintenanceMode: true,
      maintenanceMessage: "a".repeat(281),
    });
    expect(tooLongErr.error).toMatch(/exceed 280 characters/i);

    const validOn = validateSettingsPayload({
      maintenanceMode: true,
      maintenanceMessage: "Closed today for pump maintenance.",
    });
    expect(validOn.error).toBeUndefined();
    expect(validOn.data?.maintenanceMode).toBe(true);
    expect(validOn.data?.maintenanceMessage).toBe("Closed today for pump maintenance.");

    const validOff = validateSettingsPayload({
      maintenanceMode: false,
      maintenanceMessage: "",
    });
    expect(validOff.error).toBeUndefined();
  });

  it("validates booking rule integer and upper/lower range bounds", () => {
    expect(validateSettingsPayload({ holdTtlMinutes: 61 }).error).toMatch(/1 and 60 minutes/i);
    expect(validateSettingsPayload({ holdTtlMinutes: 12.5 }).error).toMatch(/whole number/i);
    expect(validateSettingsPayload({ cancellationCutoffHours: 169 }).error).toMatch(/0 and 168 hours/i);
    expect(validateSettingsPayload({ cancellationCutoffHours: 4.5 }).error).toMatch(/whole number/i);
    expect(validateSettingsPayload({ rescheduleCutoffHours: 6.5, cancellationCutoffHours: 12 }).error).toMatch(/whole number/i);
    expect(validateSettingsPayload({ maxCapacity: 25.5 }).error).toMatch(/whole number/i);

    const zeroCutoff = validateSettingsPayload({
      holdTtlMinutes: 15,
      cancellationCutoffHours: 0,
      rescheduleCutoffHours: 0,
    });
    expect(zeroCutoff.error).toBeUndefined();
    expect(zeroCutoff.data?.cancellationCutoffHours).toBe(0);
    expect(zeroCutoff.data?.rescheduleCutoffHours).toBe(0);
  });

  it("validates operating hours ordering and maxCapacity integer bounds", () => {
    expect(
      validateSettingsPayload({ openHour: 16, publicEndHour: 16, closeHour: 23 }).error
    ).toMatch(/Opening Hour < Public End Hour/i);

    expect(
      validateSettingsPayload({ openHour: 9, publicEndHour: 22, closeHour: 20 }).error
    ).toMatch(/Public End Hour <= Closing Hour/i);

    expect(
      validateSettingsPayload({ openHour: 9, publicEndHour: 16, closeHour: 25 }).error
    ).toMatch(/Closing Hour <= 24/i);

    expect(
      validateSettingsPayload({ openHour: 9.5, publicEndHour: 16, closeHour: 23 }).error
    ).toMatch(/Operating hours must satisfy/i);

    expect(validateSettingsPayload({ maxCapacity: 0 }).error).toMatch(/positive numbers/i);
    expect(validateSettingsPayload({ maxCapacity: 201 }).error).toMatch(/1 and 200/i);

    const validSchedule = validateSettingsPayload({
      openHour: 6,
      publicEndHour: 15,
      closeHour: 24,
      maxCapacity: 30,
      familyBaseGuests: 12,
    });
    expect(validSchedule.error).toBeUndefined();
    expect(validSchedule.data?.openHour).toBe(6);
    expect(validSchedule.data?.closeHour).toBe(24);
    expect(validSchedule.data?.maxCapacity).toBe(30);
  });

  it("validates pricing upper bounds and resolves zero extra/advance rates for bookings and overstay", () => {
    expect(validateSettingsPayload({ defaultPublicRate: 10001 }).error).toMatch(/10,000/);
    expect(validateSettingsPayload({ defaultFamilyBaseRate: 100001 }).error).toMatch(/1,00,000/);
    expect(validateSettingsPayload({ familyExtraRate: 10001 }).error).toMatch(/10,000/);
    expect(validateSettingsPayload({ familyBaseGuests: 12.5 }).error).toMatch(/whole number/i);

    const zeroConfig = resolvePricingConfig({
      defaultPublicRate: 200,
      defaultFamilyBaseRate: 2000,
      familyBaseGuests: 10,
      familyExtraRate: 0,
      familyAdvanceAmount: 0,
    });
    expect(zeroConfig.familyExtraRate).toBe(0);
    expect(zeroConfig.familyAdvanceAmount).toBe(0);

    const pubOver = calculatePublicOverstay(20, 2, zeroConfig.defaultPublicRate);
    expect(pubOver.isGracePeriod).toBe(false);
    expect(pubOver.projectedCharge).toBe(400);

    const privOver = calculatePrivateOverstay(20, 12, zeroConfig);
    expect(privOver.billedIncrements).toBe(2);
    expect(privOver.projectedCharge).toBe(1000);
  });

  it("validates general and branding fields cleanly and formats contact links", () => {
    expect(validateSettingsPayload({ poolName: "" }).error).toMatch(/Pool Name/i);
    expect(validateSettingsPayload({ poolName: "A" }).error).toMatch(/between 2 and 80/i);
    expect(validateSettingsPayload({ poolName: "X".repeat(81) }).error).toMatch(/between 2 and 80/i);

    expect(validateSettingsPayload({ address: "Home" }).error).toMatch(/Address/i);
    expect(validateSettingsPayload({ address: "Y".repeat(241) }).error).toMatch(/between 5 and 240/i);

    expect(validateSettingsPayload({ contactPhone: "12345" }).error).toMatch(/Contact Phone/i);
    expect(validateSettingsPayload({ contactPhone: "not-a-phone" }).error).toMatch(/Contact Phone/i);
    expect(isValidContactPhone("+91 99477 14716")).toBe(true);
    expect(isValidContactPhone("9876543210")).toBe(true);

    expect(validateSettingsPayload({ contactEmail: "invalid-email" }).error).toMatch(/Contact Email/i);
    expect(validateSettingsPayload({ contactEmail: "" }).error).toMatch(/Contact Email/i);
    expect(isValidContactEmail("desk@makindoorpool.com")).toBe(true);

    const partialUpdate = validateSettingsPayload(
      { poolName: "  Aqua Oasis Pool  " },
      {
        poolName: DEFAULT_FACILITY_BRANDING.poolName,
        address: DEFAULT_FACILITY_BRANDING.address,
        contactPhone: DEFAULT_FACILITY_BRANDING.contactPhone,
        contactEmail: DEFAULT_FACILITY_BRANDING.contactEmail,
      }
    );
    expect(partialUpdate.error).toBeUndefined();
    expect(partialUpdate.data?.poolName).toBe("Aqua Oasis Pool");
    expect(partialUpdate.data?.contactEmail).toBe(DEFAULT_FACILITY_BRANDING.contactEmail);

    expect(toTelHref("+91 99477 14716")).toBe("tel:+919947714716");
    expect(toWhatsAppHref("+91 99477 14716")).toBe("https://wa.me/919947714716");
    expect(toWhatsAppHref("9947714716")).toBe("https://wa.me/919947714716");
    expect(toWhatsAppHref("")).toBe("https://wa.me/919947714716");
  });

  it("reports non-secret gateway diagnostics accurately", () => {
    const diag = getGatewayDiagnostics();
    expect(typeof diag.whatsappProvider).toBe("string");
    expect(typeof diag.whatsappConfigured).toBe("boolean");
    expect(typeof diag.smsProvider).toBe("string");
    expect(typeof diag.smsConfigured).toBe("boolean");
    expect(typeof diag.emailProvider).toBe("string");
    expect(typeof diag.emailConfigured).toBe("boolean");
    expect(diag.appUrl).toBeTruthy();
  });

  it("enforces SETTINGS_MANAGE permission on POST /api/admin/settings and GET /api/admin/settings/export", async () => {
    const { POST } = await import("@/app/api/admin/settings/route");
    const { GET: exportGet } = await import("@/app/api/admin/settings/export/route");

    mockGetCurrentUser.mockResolvedValue({
      userId: "staff-1",
      email: "staff@mak.local",
      role: "RECEPTIONIST",
      permissions: ["walkin.manage"],
    });

    const postRes = await POST(
      new NextRequest("http://localhost:3000/api/admin/settings", {
        method: "POST",
        body: JSON.stringify({ defaultPublicRate: 200 }),
      })
    );
    expect(postRes.status).toBe(403);

    const exportRes = await exportGet(
      new NextRequest("http://localhost:3000/api/admin/settings/export?scope=settings")
    );
    expect(exportRes.status).toBe(403);
  });

  it("maps section-level UI validation errors and gallery image URLs accurately", () => {
    const baseSettings = {
      poolName: DEFAULT_FACILITY_BRANDING.poolName,
      address: DEFAULT_FACILITY_BRANDING.address,
      contactPhone: DEFAULT_FACILITY_BRANDING.contactPhone,
      contactEmail: DEFAULT_FACILITY_BRANDING.contactEmail,
      openHour: 9,
      publicEndHour: 16,
      closeHour: 23,
      maxCapacity: 25,
      defaultPublicRate: 150,
      defaultFamilyBaseRate: 1500,
      familyBaseGuests: 12,
      familyExtraRate: 100,
      familyAdvanceAmount: 750,
      holdTtlMinutes: 15,
      cancellationCutoffHours: 12,
      rescheduleCutoffHours: 6,
      maintenanceMode: false,
      maintenanceMessage: "",
      receiptFooter: "",
    };

    const validMap = getSettingsValidationMap(baseSettings);
    expect(validMap.firstInvalidSection).toBeNull();
    expect(Object.values(validMap.sectionInvalid).some(Boolean)).toBe(false);

    // Cleared number input (NaN) flags pricing cleanly
    const nanRateMap = getSettingsValidationMap({ ...baseSettings, defaultPublicRate: NaN });
    expect(nanRateMap.fields.publicRateInvalid).toBe(true);
    expect(nanRateMap.sectionInvalid.pricing).toBe(true);
    expect(nanRateMap.firstInvalidSection).toBe("pricing");
    expect(validateSettingsPayload({ defaultPublicRate: NaN }, baseSettings).error).toBeTruthy();

    // Maintenance notice & receipt footer validation
    const sysMap = getSettingsValidationMap({
      ...baseSettings,
      maintenanceMode: true,
      maintenanceMessage: "abc",
      receiptFooter: "R".repeat(241),
    });
    expect(sysMap.fields.maintenanceMessageInvalid).toBe(true);
    expect(sysMap.fields.receiptFooterInvalid).toBe(true);
    expect(sysMap.sectionInvalid.system).toBe(true);
    expect(sysMap.sectionInvalid.receipts).toBe(true);
    expect(sysMap.firstInvalidSection).toBe("receipts");

    expect(isValidGalleryImageUrl("https://example.com/pool.jpg")).toBe(true);
    expect(isValidGalleryImageUrl("/images/pool.jpg")).toBe(true);
    expect(isValidGalleryImageUrl("ftp://invalid.com/a.jpg")).toBe(false);
    expect(isValidGalleryImageUrl("not a url")).toBe(false);
  });

  it("validates, normalizes, and falls back safely for configurable FAQ lists", () => {
    const validFaqJson = JSON.stringify([
      {
        id: "faq-custom-1",
        category: "BOOKING",
        question: "  Is parking available? ",
        answer: "  Yes, free covered parking is available outside the pool.  ",
      },
    ]);

    const parsedCheck = validateFaqListPayload(validFaqJson);
    expect(parsedCheck.valid).toBe(true);
    expect(parsedCheck.items?.[0].question).toBe("Is parking available?");

    const invalidCheck = validateFaqListPayload([]);
    expect(invalidCheck.valid).toBe(false);
    expect(invalidCheck.error).toMatch(/at least 1 FAQ/i);

    const invalidCategory = validateFaqListPayload([
      { id: "x", category: "UNKNOWN", question: "Valid Q?", answer: "Valid answer text." },
    ]);
    expect(invalidCategory.valid).toBe(false);

    const settingsResult = validateSettingsPayload({ faqData: validFaqJson });
    expect(settingsResult.error).toBeUndefined();
    expect(settingsResult.data?.faqData).toBe(parsedCheck.serialized);

    const badSettings = validateSettingsPayload({ faqData: "not-json" });
    expect(badSettings.error).toMatch(/valid JSON/i);

    expect(parseFaqItems(null).length).toBe(7);
    expect(parseFaqItems(parsedCheck.serialized).length).toBe(1);
  });

  it("validates, parses, and falls back safely for configurable site media and YouTube URLs", () => {
    const validMedia = {
      ...DEFAULT_SITE_MEDIA,
      heroVideoUrl: "https://cdn.example.com/pool-hero.mp4",
      aboutVideoUrl: "https://youtu.be/dQw4w9WgXcQ",
      mainPoolPhotoUrl: "data:image/webp;base64,UklGRh4AAABXRUJQVlA4",
      kidsPoolPhotoUrl: "/images/mak-indoor-pool.jpg",
    };

    const mediaCheck = validateSiteMediaPayload(validMedia);
    expect(mediaCheck.valid).toBe(true);
    expect(getYouTubeEmbedUrl(validMedia.aboutVideoUrl)).toBe(
      "https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0"
    );
    expect(getYouTubeEmbedUrl(validMedia.aboutVideoUrl, { mutedLoop: true })).toBe(
      "https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=1&mute=1&loop=1&playlist=dQw4w9WgXcQ&rel=0"
    );
    expect(getYouTubeEmbedUrl("/videos/hero-bg.mp4")).toBeNull();

    const invalidSvg = validateSiteMediaPayload({
      ...validMedia,
      mainPoolPhotoUrl: "data:image/svg+xml;base64,PHN2Zz4=",
    });
    expect(invalidSvg.valid).toBe(false);

    const invalidVideo = validateSiteMediaPayload({
      ...validMedia,
      heroVideoUrl: "javascript:alert(1)",
    });
    expect(invalidVideo.valid).toBe(false);

    const settingsRes = validateSettingsPayload({ siteMediaData: JSON.stringify(validMedia) });
    expect(settingsRes.error).toBeUndefined();
    expect(parseSiteMedia(settingsRes.data?.siteMediaData).heroVideoUrl).toBe(
      "https://cdn.example.com/pool-hero.mp4"
    );
    expect(parseSiteMedia("bad-json")).toEqual(DEFAULT_SITE_MEDIA);
  });

  it("enforces permissions, rejects invalid uploads, and streams uploaded MP4 bytes safely", async () => {
    const fs = await import("fs/promises");
    const path = await import("path");
    const { POST: uploadPost } = await import("@/app/api/admin/upload-video/route");
    const { GET: mediaGet } = await import("@/app/api/media/videos/[filename]/route");

    mockGetCurrentUser.mockResolvedValue(null);
    const unauthRes = await uploadPost(
      new NextRequest("http://localhost:3000/api/admin/upload-video", { method: "POST" })
    );
    expect(unauthRes.status).toBe(401);

    mockGetCurrentUser.mockResolvedValue({
      userId: "staff-1",
      email: "staff@mak.local",
      role: "RECEPTIONIST",
      permissions: ["walkin.manage"],
    });
    const forbidRes = await uploadPost(
      new NextRequest("http://localhost:3000/api/admin/upload-video", { method: "POST" })
    );
    expect(forbidRes.status).toBe(403);

    // Owner upload with invalid file extension/mime
    mockGetCurrentUser.mockResolvedValue({
      userId: "owner-1",
      email: "owner@mak.local",
      role: "POOL_OWNER",
      permissions: ["*"],
    });
    const badForm = new FormData();
    badForm.append("file", new File(["hello"], "notes.txt", { type: "text/plain" }));
    const badRes = await uploadPost(
      new NextRequest("http://localhost:3000/api/admin/upload-video", {
        method: "POST",
        body: badForm,
      })
    );
    expect(badRes.status).toBe(400);

    // Owner upload with valid MP4 payload & range GET verification
    const okForm = new FormData();
    okForm.append(
      "file",
      new File([new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112])], "vitest-clip.mp4", {
        type: "video/mp4",
      })
    );
    const okRes = await uploadPost(
      new NextRequest("http://localhost:3000/api/admin/upload-video", {
        method: "POST",
        body: okForm,
      })
    );
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.url).toMatch(/^\/api\/media\/videos\/vitest-clip-.*\.mp4$/);

    const uploadedFilename = okJson.url.split("/").pop()!;
    try {
      const rangeRes = await mediaGet(
        new NextRequest(`http://localhost:3000${okJson.url}`, {
          headers: { range: "bytes=0-3" },
        }),
        { params: { filename: uploadedFilename } }
      );
      expect(rangeRes.status).toBe(206);
      expect(rangeRes.headers.get("content-range")).toBe("bytes 0-3/8");

      const traversalRes = await mediaGet(
        new NextRequest("http://localhost:3000/api/media/videos/..secret.mp4"),
        { params: { filename: "..secret.mp4" } }
      );
      expect(traversalRes.status).toBe(404);
    } finally {
      await fs.unlink(path.join(process.cwd(), "uploads", "videos", uploadedFilename)).catch(() => {});
    }
  });

  it("reports TEXTBEE SMS gateway diagnostics accurately", () => {
    const prevProvider = process.env.SMS_PROVIDER;
    const prevKey = process.env.TEXTBEE_API_KEY;
    try {
      process.env.SMS_PROVIDER = "TEXTBEE";
      process.env.TEXTBEE_API_KEY = "";
      expect(getGatewayDiagnostics().smsProvider).toBe("TEXTBEE");
      expect(getGatewayDiagnostics().smsConfigured).toBe(false);

      process.env.TEXTBEE_API_KEY = "tb_live_key";
      expect(getGatewayDiagnostics().smsConfigured).toBe(true);
    } finally {
      process.env.SMS_PROVIDER = prevProvider;
      process.env.TEXTBEE_API_KEY = prevKey;
    }
  });
});
