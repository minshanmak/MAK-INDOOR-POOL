"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  AlertTriangle,
  Bell,
  Building,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileJson,
  FileSpreadsheet,
  HelpCircle,
  Images,
  IndianRupee,
  MoveDown,
  MoveUp,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";
const AuditLogsView = dynamic(() => import("@/components/admin/AuditLogsView"), { ssr: false });
const AddonCatalogManager = dynamic(() => import("@/components/admin/AddonCatalogManager"), { ssr: false });
const FaqSettingsManager = dynamic(() => import("@/components/admin/FaqSettingsManager"), { ssr: false });
const SiteMediaManager = dynamic(() => import("@/components/admin/SiteMediaManager"), { ssr: false });
const ThermalReceiptPaper = dynamic(
  () => import("@/components/admin/ThermalReceiptSlip").then((m) => m.ThermalReceiptPaper),
  { ssr: false }
);
import {
  calculateBookingPrice,
  calculatePrivateOverstay,
  calculatePublicOverstay,
} from "@/lib/pricing";
import { AddonCatalogItemDTO, getAddonStockStatus } from "@/lib/addon-presets";
import {
  DEFAULT_GALLERY_PHOTOS,
  GALLERY_CATEGORIES,
  GalleryPhotoItem,
  parseGalleryPhotos,
} from "@/lib/default-gallery";
import {
  buildFaqTemplateParamsFromSettings,
  DEFAULT_FAQS,
  FaqItem,
  parseFaqItems,
} from "@/lib/default-faqs";
import {
  DEFAULT_SITE_MEDIA,
  parseSiteMedia,
  SiteMediaConfig,
} from "@/lib/site-media";
import { compressImageFile } from "@/lib/client-image";
import {
  DEFAULT_RECEIPT_FOOTER,
  GatewayDiagnostics,
  getSettingsValidationMap,
  isValidGalleryImageUrl,
  SettingsSection,
  validateSettingsPayload,
} from "@/lib/settings-validation";

const parseNumInput = (raw: string): number => (raw.trim() === "" ? NaN : Number(raw));
const numVal = (n: number): number | "" => (Number.isFinite(n) ? n : "");

interface PoolSettingsForm {
  poolName: string;
  address: string;
  contactPhone: string;
  contactEmail: string;
  openHour: number;
  closeHour: number;
  publicEndHour: number;
  maxCapacity: number;
  defaultPublicRate: number;
  defaultFamilyBaseRate: number;
  familyBaseGuests: number;
  familyExtraRate: number;
  familyAdvanceAmount: number;
  holdTtlMinutes: number;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  cancellationCutoffHours: number;
  rescheduleCutoffHours: number;
  receiptFooter: string;
  galleryData: string;
  faqData: string;
  siteMediaData: string;
}

const DEFAULT_SETTINGS: PoolSettingsForm = {
  poolName: "M.A.K Indoor Pool",
  address: "Kalathingalpara, Moonniyur, Malappuram, Kerala",
  contactPhone: "+91 99477 14716",
  contactEmail: "info@makindoorpool.com",
  openHour: 9,
  closeHour: 23,
  publicEndHour: 16,
  maxCapacity: 25,
  defaultPublicRate: 150,
  defaultFamilyBaseRate: 1500,
  familyBaseGuests: 12,
  familyExtraRate: 100,
  familyAdvanceAmount: 750,
  holdTtlMinutes: 15,
  maintenanceMode: false,
  maintenanceMessage: "",
  cancellationCutoffHours: 12,
  rescheduleCutoffHours: 6,
  receiptFooter: "",
  galleryData: JSON.stringify(DEFAULT_GALLERY_PHOTOS),
  faqData: JSON.stringify(DEFAULT_FAQS),
  siteMediaData: JSON.stringify(DEFAULT_SITE_MEDIA),
};

const SAMPLE_SLIP = {
  title: "ADMISSION & POS SLIP",
  receiptNumber: "REC-20261130-001",
  referenceId: "MAK-20261130-SAMPLE",
  customerName: "Salmanul Faris",
  customerPhone: "+91 98470 00123",
  sessionType: "PUBLIC SWIM (1 Hr)",
  dateStr: "2026-11-30",
  timeWindow: "09:00 AM - 10:00 AM",
  guests: 2,
  lockerNumber: "L-14",
  lineItems: [
    { label: "Swimming Entry x2", amount: 300 },
    { label: "Diving Goggles (Rent)", amount: 50 },
  ],
  totalAmount: 350,
  paidAmount: 350,
  paymentMethod: "UPI",
};

function formatHour12(hour: number): string {
  const h = ((Number(hour) % 24) + 24) % 24;
  if (h === 0) return "12:00 AM";
  if (h === 12) return "12:00 PM";
  return h > 12 ? `${h - 12}:00 PM` : `${h}:00 AM`;
}

function normalizeLoadedSettings(raw: any): PoolSettingsForm {
  const src = raw || {};
  return {
    poolName: src.poolName || DEFAULT_SETTINGS.poolName,
    address: src.address || DEFAULT_SETTINGS.address,
    contactPhone: src.contactPhone || DEFAULT_SETTINGS.contactPhone,
    contactEmail: src.contactEmail || DEFAULT_SETTINGS.contactEmail,
    openHour: Number(src.openHour ?? DEFAULT_SETTINGS.openHour),
    closeHour: Number(src.closeHour ?? DEFAULT_SETTINGS.closeHour),
    publicEndHour: Number(src.publicEndHour ?? DEFAULT_SETTINGS.publicEndHour),
    maxCapacity: Number(src.maxCapacity ?? DEFAULT_SETTINGS.maxCapacity),
    defaultPublicRate: Number(src.defaultPublicRate ?? DEFAULT_SETTINGS.defaultPublicRate),
    defaultFamilyBaseRate: Number(
      src.defaultFamilyBaseRate ?? DEFAULT_SETTINGS.defaultFamilyBaseRate
    ),
    familyBaseGuests: Number(src.familyBaseGuests ?? DEFAULT_SETTINGS.familyBaseGuests),
    familyExtraRate: Number(src.familyExtraRate ?? DEFAULT_SETTINGS.familyExtraRate),
    familyAdvanceAmount: Number(
      src.familyAdvanceAmount ?? DEFAULT_SETTINGS.familyAdvanceAmount
    ),
    holdTtlMinutes: Number(src.holdTtlMinutes ?? DEFAULT_SETTINGS.holdTtlMinutes),
    maintenanceMode: Boolean(src.maintenanceMode ?? false),
    maintenanceMessage: src.maintenanceMessage || "",
    cancellationCutoffHours: Number(
      src.cancellationCutoffHours ?? DEFAULT_SETTINGS.cancellationCutoffHours
    ),
    rescheduleCutoffHours: Number(
      src.rescheduleCutoffHours ?? DEFAULT_SETTINGS.rescheduleCutoffHours
    ),
    receiptFooter: src.receiptFooter || "",
    galleryData: src.galleryData || JSON.stringify(parseGalleryPhotos(src.galleryData)),
    faqData:
      src.faqData ||
      JSON.stringify(parseFaqItems(src.faqData, buildFaqTemplateParamsFromSettings(src))),
    siteMediaData: src.siteMediaData || JSON.stringify(parseSiteMedia(src.siteMediaData)),
  };
}

export default function AdminSettingsPage() {
  const [settings, setSettings] = useState<PoolSettingsForm>(DEFAULT_SETTINGS);
  const [savedSnapshot, setSavedSnapshot] = useState<string>("");
  const [settingsHistory, setSettingsHistory] = useState<Array<{ savedAt: string; snapshot: string }>>([]);
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [gatewayStatus, setGatewayStatus] = useState<GatewayDiagnostics | null>(null);
  const [operationalImpact, setOperationalImpact] = useState<{
    activeInPoolCount: number;
    upcomingBookingsCount: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; msg: string } | null>(
    null
  );

  const [activeSection, setActiveSection] = useState<SettingsSection>("general");

  // Add-ons Catalog State
  const [addonCatalog, setAddonCatalog] = useState<AddonCatalogItemDTO[]>([]);

  // Public Gallery Studio State
  const [galleryPhotos, setGalleryPhotos] = useState<GalleryPhotoItem[]>(DEFAULT_GALLERY_PHOTOS);
  const [faqItems, setFaqItems] = useState<FaqItem[]>(DEFAULT_FAQS);
  const [siteMedia, setSiteMedia] = useState<SiteMediaConfig>(DEFAULT_SITE_MEDIA);
  const [galleryFilter, setGalleryFilter] = useState<string>("ALL");
  const [confirmResetGallery, setConfirmResetGallery] = useState(false);
  const [confirmDeletePhotoId, setConfirmDeletePhotoId] = useState<string | null>(null);
  const [isPhotoModalOpen, setIsPhotoModalOpen] = useState(false);
  const [editingPhotoIndex, setEditingPhotoIndex] = useState<number | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photoForm, setPhotoForm] = useState<GalleryPhotoItem>({
    id: "",
    title: "",
    category: "POOL",
    categoryLabel: "Main Pool",
    desc: "",
    src: "",
    isFeatured: false,
  });

  // Data Export State
  const [exportingScope, setExportingScope] = useState<string | null>(null);

  const fetchSettings = async () => {
    setLoading(true);
    try {
      const [res, addonRes] = await Promise.all([
        fetch("/api/admin/settings"),
        fetch("/api/admin/addons?all=true"),
      ]);
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || "Failed to load system settings.");
      }
      if (addonRes.ok) {
        const addonJson = await addonRes.json();
        setAddonCatalog(addonJson.items || []);
      }
      const normalized = normalizeLoadedSettings(json.settings);
      const parsedPhotos = parseGalleryPhotos(json.settings?.galleryData);
      const parsedFaqs = parseFaqItems(
        json.settings?.faqData,
        buildFaqTemplateParamsFromSettings(json.settings)
      );
      const parsedMedia = parseSiteMedia(json.settings?.siteMediaData);
      normalized.galleryData = JSON.stringify(parsedPhotos);
      normalized.faqData = JSON.stringify(parsedFaqs);
      normalized.siteMediaData = JSON.stringify(parsedMedia);
      setSettings(normalized);
      setGalleryPhotos(parsedPhotos);
      setFaqItems(parsedFaqs);
      setSiteMedia(parsedMedia);
      setSavedSnapshot(JSON.stringify(normalized));
      if (json.gatewayStatus) {
        setGatewayStatus(json.gatewayStatus);
      }
      if (json.operationalImpact) {
        setOperationalImpact(json.operationalImpact);
      }
    } catch (err: any) {
      console.error(err);
      setFeedback({ type: "error", msg: err?.message || "Failed to load system settings." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (typeof window !== "undefined") {
      const qSec = new URLSearchParams(window.location.search).get("section")?.toLowerCase();
      const validSections: SettingsSection[] = [
        "general",
        "pricing",
        "hours",
        "rules",
        "addons",
        "receipts",
        "gallery",
        "system",
      ];
      if (qSec && validSections.includes(qSec as SettingsSection)) {
        setActiveSection(qSec as SettingsSection);
      }
    }
    fetchSettings();
  }, []);

  const savedSnapshotObj = useMemo(() => {
    if (!savedSnapshot) return null;
    try {
      return JSON.parse(savedSnapshot) as PoolSettingsForm;
    } catch {
      return null;
    }
  }, [savedSnapshot]);

  const isDirty = useMemo(() => {
    if (!savedSnapshotObj) return false;
    return (Object.keys(settings) as Array<keyof PoolSettingsForm>).some(
      (k) => settings[k] !== savedSnapshotObj[k]
    );
  }, [settings, savedSnapshotObj]);

  const liveValidation = useMemo(() => validateSettingsPayload(settings), [settings]);
  const validationMap = useMemo(() => getSettingsValidationMap(settings), [settings]);

  const rateSimulation = useMemo(() => {
    const config = {
      defaultPublicRate: Math.max(1, settings.defaultPublicRate || 1),
      defaultFamilyBaseRate: Math.max(1, settings.defaultFamilyBaseRate || 1),
      familyBaseGuests: Math.max(1, settings.familyBaseGuests || 1),
      familyExtraRate: Math.max(0, settings.familyExtraRate || 0),
      familyAdvanceAmount: Math.max(0, settings.familyAdvanceAmount || 0),
    };
    const publicSample = calculateBookingPrice("PUBLIC", 1, 2, config);
    const familyBaseSample = calculateBookingPrice("FAMILY", 1, config.familyBaseGuests, config);
    const familyExtraSample = calculateBookingPrice(
      "FAMILY",
      1,
      config.familyBaseGuests + 3,
      config
    );
    const publicOverstay20m = calculatePublicOverstay(20, 2, config.defaultPublicRate);
    const privateOverstay20m = calculatePrivateOverstay(20, config.familyBaseGuests, config);
    return {
      publicSample,
      familyBaseSample,
      familyExtraSample,
      publicOverstay20m,
      privateOverstay20m,
    };
  }, [settings]);

  const settingDiffs = useMemo(() => {
    if (!savedSnapshot) return [];
    try {
      const prevObj = JSON.parse(savedSnapshot) as PoolSettingsForm;
      const fields: Array<{ key: keyof PoolSettingsForm; label: string }> = [
        { key: "poolName", label: "Pool Name" },
        { key: "contactPhone", label: "Contact Phone" },
        { key: "contactEmail", label: "Contact Email" },
        { key: "address", label: "Address" },
        { key: "defaultPublicRate", label: "Public Rate (₹/hr)" },
        { key: "defaultFamilyBaseRate", label: "Family Base Rate (₹/hr)" },
        { key: "familyBaseGuests", label: "Family Base Guests" },
        { key: "familyExtraRate", label: "Extra Guest Rate (₹/hr)" },
        { key: "familyAdvanceAmount", label: "Family Advance (₹)" },
        { key: "openHour", label: "Open Hour" },
        { key: "publicEndHour", label: "Public Cutoff Hour" },
        { key: "closeHour", label: "Close Hour" },
        { key: "maxCapacity", label: "Max Capacity" },
        { key: "holdTtlMinutes", label: "Slot Hold TTL (min)" },
        { key: "cancellationCutoffHours", label: "Cancel Cutoff (hrs)" },
        { key: "rescheduleCutoffHours", label: "Reschedule Cutoff (hrs)" },
        { key: "maintenanceMode", label: "Maintenance Mode" },
        { key: "maintenanceMessage", label: "Maintenance Notice" },
        { key: "receiptFooter", label: "Receipt Footer" },
      ];
      const diffs: Array<{ label: string; oldVal: string; newVal: string }> = [];
      for (const f of fields) {
        const oldVal = String(prevObj[f.key] ?? "");
        const newVal = String(settings[f.key] ?? "");
        if (oldVal !== newVal) {
          diffs.push({ label: f.label, oldVal: oldVal || "—", newVal: newVal || "—" });
        }
      }
      if (prevObj.galleryData !== settings.galleryData) {
        diffs.push({ label: "Public Gallery", oldVal: "Previous", newVal: "Updated" });
      }
      if (prevObj.faqData !== settings.faqData) {
        diffs.push({ label: "Website FAQs", oldVal: "Previous", newVal: "Updated" });
      }
      if (prevObj.siteMediaData !== settings.siteMediaData) {
        diffs.push({ label: "Site Media / Videos", oldVal: "Previous", newVal: "Updated" });
      }
      return diffs;
    } catch {
      return [];
    }
  }, [settings, savedSnapshot]);

  const commitSaveSettings = async (overrideForm?: PoolSettingsForm) => {
    setFeedback(null);
    setSaving(true);
    try {
      const target = overrideForm || settings;
      const payload = overrideForm
        ? overrideForm
        : {
            ...settings,
            galleryData: JSON.stringify(galleryPhotos),
            faqData: JSON.stringify(faqItems),
            siteMediaData: JSON.stringify(siteMedia),
          };
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to update settings.");
      }
      if (savedSnapshot && !overrideForm) {
        setSettingsHistory((prev) => [
          { savedAt: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }), snapshot: savedSnapshot },
          ...prev.slice(0, 4),
        ]);
      }
      const normalized = normalizeLoadedSettings(json.settings);
      const parsedPhotos = parseGalleryPhotos(json.settings?.galleryData);
      const parsedFaqs = parseFaqItems(
        json.settings?.faqData,
        buildFaqTemplateParamsFromSettings(json.settings)
      );
      const parsedMedia = parseSiteMedia(json.settings?.siteMediaData);
      normalized.galleryData = JSON.stringify(parsedPhotos);
      normalized.faqData = JSON.stringify(parsedFaqs);
      normalized.siteMediaData = JSON.stringify(parsedMedia);
      setSettings(normalized);
      setGalleryPhotos(parsedPhotos);
      setFaqItems(parsedFaqs);
      setSiteMedia(parsedMedia);
      setSavedSnapshot(JSON.stringify(normalized));
      setConfirmSaveOpen(false);
      setFeedback({
        type: "success",
        msg: overrideForm
          ? "Restored previous settings snapshot and applied live."
          : `System settings saved (${settingDiffs.length} change${settingDiffs.length === 1 ? "" : "s"} applied).`,
      });
    } catch (err: any) {
      setFeedback({ type: "error", msg: err.message || "Failed to save settings." });
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (liveValidation.error) {
      setFeedback({ type: "error", msg: liveValidation.error });
      if (validationMap.firstInvalidSection && validationMap.firstInvalidSection !== activeSection) {
        setActiveSection(validationMap.firstInvalidSection);
      }
      return;
    }

    if (settingDiffs.length === 0 && !isDirty) {
      setFeedback({ type: "success", msg: "No changes to save." });
      return;
    }

    setConfirmSaveOpen(true);
  };

  const handleUndoLastSave = async () => {
    if (settingsHistory.length === 0) return;
    const [latest, ...rest] = settingsHistory;
    const prevForm = JSON.parse(latest.snapshot) as PoolSettingsForm;
    setSettingsHistory(rest);
    await commitSaveSettings(prevForm);
  };

  const handleDiscardUnsaved = () => {
    if (!savedSnapshot) return;
    const restored: PoolSettingsForm = JSON.parse(savedSnapshot);
    setSettings(restored);
    setGalleryPhotos(parseGalleryPhotos(restored.galleryData));
    setFaqItems(parseFaqItems(restored.faqData, buildFaqTemplateParamsFromSettings(restored)));
    setSiteMedia(parseSiteMedia(restored.siteMediaData));
    setFeedback(null);
  };

  // Add-ons Reload Handler
  const reloadAddons = async () => {
    const r = await fetch("/api/admin/addons?all=true");
    if (r.ok) {
      const json = await r.json();
      setAddonCatalog(json.items || []);
    }
  };

  // Gallery, Media & FAQ Handlers
  const syncSiteMedia = (nextMedia: SiteMediaConfig) => {
    setSiteMedia(nextMedia);
    setSettings((prev) => ({
      ...prev,
      siteMediaData: JSON.stringify(nextMedia),
    }));
  };

  const syncFaqs = (nextFaqs: FaqItem[]) => {
    setFaqItems(nextFaqs);
    setSettings((prev) => ({
      ...prev,
      faqData: JSON.stringify(nextFaqs),
    }));
  };

  const syncGallery = (newPhotos: GalleryPhotoItem[]) => {
    setGalleryPhotos(newPhotos);
    setSettings((prev) => ({
      ...prev,
      galleryData: JSON.stringify(newPhotos),
    }));
  };

  const handleOpenAddPhoto = () => {
    setEditingPhotoIndex(null);
    setPhotoError(null);
    setPhotoForm({
      id: `gal-${Date.now()}`,
      title: "",
      category: "POOL",
      categoryLabel: "Main Pool",
      desc: "",
      src: "",
      isFeatured: false,
    });
    setIsPhotoModalOpen(true);
  };

  const handleOpenEditPhoto = (photoId: string) => {
    const idx = galleryPhotos.findIndex((p) => p.id === photoId);
    if (idx === -1) return;
    setEditingPhotoIndex(idx);
    setPhotoError(null);
    setPhotoForm({ ...galleryPhotos[idx] });
    setIsPhotoModalOpen(true);
  };

  const handleSavePhotoModal = () => {
    const cleanTitle = photoForm.title.trim();
    const cleanSrc = photoForm.src.trim();
    if (cleanTitle.length < 2 || cleanTitle.length > 80) {
      setPhotoError("Photo title must be between 2 and 80 characters.");
      return;
    }
    if (!isValidGalleryImageUrl(cleanSrc)) {
      setPhotoError("Image URL must start with https://, http://, or / (no spaces).");
      return;
    }

    let updated: GalleryPhotoItem[];
    if (editingPhotoIndex !== null && editingPhotoIndex >= 0) {
      updated = [...galleryPhotos];
      updated[editingPhotoIndex] = { ...photoForm, title: cleanTitle, src: cleanSrc };
    } else {
      updated = [
        ...galleryPhotos,
        {
          ...photoForm,
          id: photoForm.id || `gal-${Date.now()}`,
          title: cleanTitle,
          src: cleanSrc,
        },
      ];
    }
    syncGallery(updated);
    setIsPhotoModalOpen(false);
    setPhotoError(null);
    setFeedback({
      type: "success",
      msg:
        editingPhotoIndex !== null
          ? "Photo updated in draft. Click 'Save Changes' below to publish."
          : "Photo added to draft. Click 'Save Changes' below to publish.",
    });
  };

  const handleDeletePhoto = (photoId: string) => {
    const item = galleryPhotos.find((p) => p.id === photoId);
    if (!item) return;
    const updated = galleryPhotos.filter((p) => p.id !== photoId);
    syncGallery(updated);
    setConfirmDeletePhotoId(null);
    setFeedback({
      type: "success",
      msg: `Removed '${item.title}' from draft. Click 'Save Changes' to publish.`,
    });
  };

  const handleMovePhoto = (photoId: string, direction: "up" | "down") => {
    const idx = galleryPhotos.findIndex((p) => p.id === photoId);
    if (idx === -1) return;
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= galleryPhotos.length) return;
    const updated = [...galleryPhotos];
    const [moved] = updated.splice(idx, 1);
    updated.splice(targetIdx, 0, moved);
    syncGallery(updated);
  };

  const handleToggleFeatured = (photoId: string) => {
    const idx = galleryPhotos.findIndex((p) => p.id === photoId);
    if (idx === -1) return;
    const updated = [...galleryPhotos];
    updated[idx] = { ...updated[idx], isFeatured: !updated[idx].isFeatured };
    syncGallery(updated);
  };

  const handleResetDefaults = () => {
    syncGallery(DEFAULT_GALLERY_PHOTOS);
    setConfirmResetGallery(false);
    setFeedback({
      type: "success",
      msg: "Gallery reset to default 8 showcase images. Click 'Save Changes' to publish.",
    });
  };

  const handleExportBackup = async (scope: "settings" | "bookings" | "expenses") => {
    setExportingScope(scope);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/settings/export?scope=${scope}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Backup export failed.");
      }
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") || "";
      const match = disposition.match(/filename="([^"]+)"/);
      const filename = match ? match[1] : `mak-${scope}-export.${scope === "settings" ? "json" : "csv"}`;

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);

      setFeedback({ type: "success", msg: `Downloaded ${filename}` });
    } catch (err: any) {
      setFeedback({ type: "error", msg: err.message || "Failed to export backup." });
    } finally {
      setExportingScope(null);
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-slate-400 text-xs font-medium">
        Loading system settings...
      </div>
    );
  }

  const sections: {
    id: SettingsSection;
    label: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string;
  }[] = [
    { id: "general", label: "General & Branding", desc: "Name, phone, email and address", icon: Building },
    { id: "pricing", label: "Pricing & Overstay", desc: "Session rates and deposits", icon: IndianRupee },
    { id: "hours", label: "Hours & Capacity", desc: "Operating shifts and limits", icon: Clock },
    { id: "rules", label: "Booking Rules", desc: "Slot holds and cutoffs", icon: Shield },
    {
      id: "addons",
      label: "Counter Add-ons",
      desc: "POS rentals, sales and stock",
      icon: ShoppingBag,
      badge: (() => {
        const active = addonCatalog.filter((a) => a.isActive);
        const low = active.filter((a) => {
          const st = getAddonStockStatus(a);
          return st === "LOW" || st === "OUT";
        }).length;
        return low > 0 ? `${active.length} (${low} low)` : String(active.length);
      })(),
    },
    { id: "receipts", label: "Receipts & Gateways", desc: "Thermal slip and messaging", icon: Receipt },
    {
      id: "gallery",
      label: "Public Gallery",
      desc: "Videos, pool cards & showcase",
      icon: Images,
      badge: String(galleryPhotos.length),
    },
    {
      id: "faqs",
      label: "Public FAQs",
      desc: "Homepage questions & answers",
      icon: HelpCircle,
      badge: String(faqItems.length),
    },
    { id: "system", label: "Maintenance & Backup", desc: "Downtime lock, exports and audit", icon: ShieldCheck },
  ];

  const filteredPhotos =
    galleryFilter === "ALL"
      ? galleryPhotos
      : galleryPhotos.filter((p) => p.category === galleryFilter);

  const showSaveFooter = activeSection !== "addons";
  const publicHours =
    Number.isFinite(settings.openHour) && Number.isFinite(settings.publicEndHour)
      ? Math.max(0, settings.publicEndHour - settings.openHour)
      : 0;
  const familyHours =
    Number.isFinite(settings.publicEndHour) && Number.isFinite(settings.closeHour)
      ? Math.max(0, settings.closeHour - settings.publicEndHour)
      : 0;
  const totalOpenHours = Math.max(1, publicHours + familyHours);

  return (
    <div className="admin-page space-y-5">
      <header className="admin-page-head">
        <div>
          <p className="admin-eyebrow">Configure pool operations, pricing, and preferences</p>
          <h1 className="admin-title">System settings</h1>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap text-xs">
          {settings.maintenanceMode && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-semibold">
              <ShieldAlert className="w-3.5 h-3.5" />
              Maintenance lockout enabled
            </span>
          )}
          {liveValidation.error ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-semibold">
              <AlertTriangle className="w-3.5 h-3.5" />
              Invalid field in {sections.find((s) => s.id === validationMap.firstInvalidSection)?.label || "settings"}
            </span>
          ) : isDirty ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
              Unsaved changes
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
              <Check className="w-3.5 h-3.5" />
              All changes saved
            </span>
          )}
          {isDirty && (
            <button
              type="button"
              onClick={handleDiscardUnsaved}
              className="admin-btn-secondary"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Discard changes</span>
            </button>
          )}
          {settingsHistory.length > 0 && (
            <button
              type="button"
              disabled={saving}
              onClick={handleUndoLastSave}
              className="admin-btn-secondary"
              title={`Restore settings saved before ${settingsHistory[0].savedAt}`}
            >
              <RotateCcw className="w-3.5 h-3.5 text-amber-600" />
              <span>Undo last save</span>
            </button>
          )}
        </div>
      </header>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`px-4 py-3 rounded-2xl text-xs flex items-center justify-between gap-2 border ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-700"
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-500" />
            )}
            <span className="font-medium">{feedback.msg}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-slate-400 hover:text-slate-600 p-1 rounded"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Two-Column Shell */}
      <form noValidate onSubmit={handleSave} className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Navigation */}
        <div className="lg:col-span-3 admin-card p-2.5 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-1 gap-1.5">
          {sections.map((sec) => {
            const Icon = sec.icon;
            const isActive = activeSection === sec.id;
            const hasSectionError = validationMap.sectionInvalid[sec.id];
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveSection(sec.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-[10px] text-left transition-colors ${
                  isActive
                    ? hasSectionError
                      ? "bg-rose-600 text-white"
                      : "bg-[#e9efff] text-[#184ba9]"
                    : hasSectionError
                    ? "bg-rose-50/70 text-rose-800 hover:bg-rose-100/70 border border-rose-200"
                    : "text-[#182638] hover:bg-slate-50"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? (hasSectionError ? "text-white" : "text-[#245bcb]") : hasSectionError ? "text-rose-500" : "text-[#55657a]"
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{sec.label}</div>
                    <div
                      className={`text-xs truncate ${
                        isActive
                          ? hasSectionError
                            ? "text-rose-100"
                            : "text-[#4a6694]"
                          : hasSectionError
                          ? "text-rose-600"
                          : "text-[#55657a]"
                      }`}
                    >
                      {hasSectionError ? "Needs attention" : sec.desc}
                    </div>
                  </div>
                </div>
                {hasSectionError ? (
                  <span
                    className={`text-xs px-2 py-0.5 rounded-lg font-semibold ml-2 shrink-0 ${
                      isActive ? "bg-white/25 text-white" : "bg-rose-600 text-white"
                    }`}
                    title="Validation issue in this section"
                  >
                    Fix
                  </span>
                ) : (
                  sec.badge !== undefined && (
                    <span
                      className={`text-xs px-2 py-0.5 rounded-lg font-medium tabular-nums ml-2 shrink-0 ${
                        isActive
                          ? "bg-white/90 text-[#245bcb] border border-[#245bcb]/20"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {sec.badge}
                    </span>
                  )
                )}
              </button>
            );
          })}
        </div>

        {/* Right Panel */}
        <div className="lg:col-span-9 bg-white rounded-xl p-6 border border-slate-200 shadow-sm space-y-6">
          {/* 1. General & Branding */}
          {activeSection === "general" && (() => {
            const addrLen = settings.address.trim().length;
            const { nameInvalid, phoneInvalid, emailInvalid, addressInvalid } =
              validationMap.fields;

            return (
              <div className="space-y-5">
                <div className="border-b border-slate-100 pb-4">
                  <h2 className="font-bold text-base text-slate-900">
                    General &amp; Branding
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Facility details displayed on the public site, booking confirmation passes, and printed slips.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Pool Name
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      required
                      value={settings.poolName}
                      onChange={(e) => setSettings({ ...settings, poolName: e.target.value })}
                      className={`w-full px-3.5 py-2.5 bg-slate-50/80 border rounded-xl text-sm font-medium text-slate-900 focus:bg-white transition-colors ${
                        nameInvalid ? "border-rose-400 bg-rose-50/40" : "border-slate-200"
                      }`}
                    />
                    <span className={`text-xs block mt-1 ${nameInvalid ? "text-rose-600 font-medium" : "text-slate-400"}`}>
                      {nameInvalid
                        ? "Enter between 2 and 80 characters."
                        : "Displayed in site header, passes and thermal receipts"}
                    </span>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Contact Phone
                    </label>
                    <input
                      type="tel"
                      maxLength={25}
                      required
                      value={settings.contactPhone}
                      onChange={(e) => setSettings({ ...settings, contactPhone: e.target.value })}
                      className={`w-full px-3.5 py-2.5 bg-slate-50/80 border rounded-xl text-sm font-medium text-slate-900 tabular-nums focus:bg-white transition-colors ${
                        phoneInvalid ? "border-rose-400 bg-rose-50/40" : "border-slate-200"
                      }`}
                    />
                    <span className={`text-xs block mt-1 ${phoneInvalid ? "text-rose-600 font-medium" : "text-slate-400"}`}>
                      {phoneInvalid
                        ? "Enter a valid phone number with 10 to 15 digits."
                        : "Used for customer support and WhatsApp links"}
                    </span>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Contact Email
                    </label>
                    <input
                      type="email"
                      maxLength={120}
                      required
                      value={settings.contactEmail}
                      onChange={(e) => setSettings({ ...settings, contactEmail: e.target.value })}
                      className={`w-full px-3.5 py-2.5 bg-slate-50/80 border rounded-xl text-sm font-medium text-slate-900 focus:bg-white transition-colors ${
                        emailInvalid ? "border-rose-400 bg-rose-50/40" : "border-slate-200"
                      }`}
                    />
                    <span className={`text-xs block mt-1 ${emailInvalid ? "text-rose-600 font-medium" : "text-slate-400"}`}>
                      {emailInvalid
                        ? "Enter a valid email address."
                        : "Primary reception contact email"}
                    </span>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="font-semibold text-slate-700">Address</label>
                      <span className="text-xs tabular-nums text-slate-400">
                        {addrLen} / 240
                      </span>
                    </div>
                    <input
                      type="text"
                      maxLength={240}
                      required
                      value={settings.address}
                      onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                      className={`w-full px-3.5 py-2.5 bg-slate-50/80 border rounded-xl text-sm font-medium text-slate-900 focus:bg-white transition-colors ${
                        addressInvalid ? "border-rose-400 bg-rose-50/40" : "border-slate-200"
                      }`}
                    />
                    <span className={`text-xs block mt-1 ${addressInvalid ? "text-rose-600 font-medium" : "text-slate-400"}`}>
                      {addressInvalid
                        ? "Facility address must be between 5 and 240 characters."
                        : "Shown on Contact section, passes and receipts"}
                    </span>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* 2. Pricing & Overstay */}
          {activeSection === "pricing" && (() => {
            const {
              publicRateInvalid,
              familyBaseInvalid,
              baseGuestsInvalid,
              extraRateInvalid,
              advanceInvalid,
            } = validationMap.fields;

            return (
              <div className="space-y-5">
                <div className="border-b border-slate-100 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="font-bold text-base text-slate-900">
                      Pricing &amp; Overstay Rules
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Hourly rates and advance rules applied across online checkout, walk-ins, and overstay billing.
                    </p>
                  </div>
                  <Link
                    href="/admin/memberships?tab=plans"
                    className="text-xs font-semibold text-[#245bcb] hover:underline inline-flex items-center gap-1 self-start sm:self-auto"
                  >
                    Membership Plans
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Link>
                </div>

                {/* Quick Tariff Presets */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-medium text-slate-500">Presets:</span>
                  {[
                    { label: "Standard", pub: 150, fam: 1500, extra: 100, adv: 750 },
                    { label: "Weekend Peak", pub: 200, fam: 2000, extra: 150, adv: 1000 },
                    { label: "Off-Peak", pub: 120, fam: 1200, extra: 80, adv: 600 },
                  ].map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() =>
                        setSettings({
                          ...settings,
                          defaultPublicRate: p.pub,
                          defaultFamilyBaseRate: p.fam,
                          familyExtraRate: p.extra,
                          familyAdvanceAmount: p.adv,
                        })
                      }
                      className="px-3 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium transition-colors"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Public Rate (₹ per hour per swimmer)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      required
                      value={numVal(settings.defaultPublicRate)}
                      onChange={(e) =>
                        setSettings({ ...settings, defaultPublicRate: parseNumInput(e.target.value) })
                      }
                      className={`w-full px-3.5 py-2.5 bg-slate-50/80 border rounded-xl text-sm font-semibold tabular-nums text-slate-900 focus:bg-white transition-colors ${
                        publicRateInvalid ? "border-rose-400 bg-rose-50/40" : "border-slate-200"
                      }`}
                    />
                    <span className={`text-xs block mt-1 ${publicRateInvalid ? "text-rose-600 font-medium" : "text-slate-400"}`}>
                      {publicRateInvalid ? "Enter ₹1 to ₹10,000 per hour." : "Applies to online, walk-in and public overstay"}
                    </span>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Family Base Rate (₹ per hour)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100000}
                      required
                      value={numVal(settings.defaultFamilyBaseRate)}
                      onChange={(e) =>
                        setSettings({ ...settings, defaultFamilyBaseRate: parseNumInput(e.target.value) })
                      }
                      className={`w-full px-3.5 py-2.5 bg-slate-50/80 border rounded-xl text-sm font-semibold tabular-nums text-slate-900 focus:bg-white transition-colors ${
                        familyBaseInvalid ? "border-rose-400 bg-rose-50/40" : "border-slate-200"
                      }`}
                    />
                    <span className={`text-xs block mt-1 ${familyBaseInvalid ? "text-rose-600 font-medium" : "text-slate-400"}`}>
                      {familyBaseInvalid ? "Enter ₹1 to ₹1,00,000 per hour." : `Covers up to ${settings.familyBaseGuests || 0} guests per hour`}
                    </span>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Family Included Guests
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={Number.isFinite(settings.maxCapacity) ? settings.maxCapacity : 200}
                      step={1}
                      required
                      value={numVal(settings.familyBaseGuests)}
                      onChange={(e) =>
                        setSettings({ ...settings, familyBaseGuests: parseNumInput(e.target.value) })
                      }
                      className={`w-full px-3.5 py-2.5 bg-slate-50/80 border rounded-xl text-sm font-semibold tabular-nums text-slate-900 focus:bg-white transition-colors ${
                        baseGuestsInvalid ? "border-rose-400 bg-rose-50/40" : "border-slate-200"
                      }`}
                    />
                    <span className={`text-xs block mt-1 ${baseGuestsInvalid ? "text-rose-600 font-medium" : "text-slate-400"}`}>
                      {baseGuestsInvalid
                        ? `Whole number between 1 and ${Number.isFinite(settings.maxCapacity) ? settings.maxCapacity : 200}`
                        : `Pool capacity limit is ${settings.maxCapacity}`}
                    </span>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Extra Family Guest (₹ per hour)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      required
                      value={numVal(settings.familyExtraRate)}
                      onChange={(e) =>
                        setSettings({ ...settings, familyExtraRate: parseNumInput(e.target.value) })
                      }
                      className={`w-full px-3.5 py-2.5 bg-slate-50/80 border rounded-xl text-sm font-semibold tabular-nums text-slate-900 focus:bg-white transition-colors ${
                        extraRateInvalid ? "border-rose-400 bg-rose-50/40" : "border-slate-200"
                      }`}
                    />
                    <span className={`text-xs block mt-1 ${extraRateInvalid ? "text-rose-600 font-medium" : "text-slate-400"}`}>
                      {extraRateInvalid
                        ? "Enter ₹0 to ₹10,000 per hour."
                        : `Charged per guest above ${settings.familyBaseGuests || 0}`}
                    </span>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Family Online Advance (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={Number.isFinite(settings.defaultFamilyBaseRate) ? settings.defaultFamilyBaseRate : 100000}
                      required
                      value={numVal(settings.familyAdvanceAmount)}
                      onChange={(e) =>
                        setSettings({ ...settings, familyAdvanceAmount: parseNumInput(e.target.value) })
                      }
                      className={`w-full px-3.5 py-2.5 bg-slate-50/80 border rounded-xl text-sm font-semibold tabular-nums text-slate-900 focus:bg-white transition-colors ${
                        advanceInvalid ? "border-rose-400 bg-rose-50/40" : "border-slate-200"
                      }`}
                    />
                    <span className={`text-xs block mt-1 ${advanceInvalid ? "text-rose-600 font-medium" : "text-slate-400"}`}>
                      {advanceInvalid
                        ? `Must not exceed 1-hour base rate (₹${Number.isFinite(settings.defaultFamilyBaseRate) ? settings.defaultFamilyBaseRate : 0})`
                        : `Up to ₹${settings.defaultFamilyBaseRate || 0} base rate`}
                    </span>
                  </div>
                </div>

                {/* Rate & Overstay Summary */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-2">
                    <div className="font-semibold text-slate-800">Sample Booking Calculations</div>
                    <div className="flex justify-between text-slate-600">
                      <span>2 public swimmers for 1 hour</span>
                      <span className="font-semibold text-slate-900 tabular-nums">
                        ₹{rateSimulation.publicSample.totalPrice}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Family ({settings.familyBaseGuests || 0} guests, 1 hour)</span>
                      <span className="font-semibold text-slate-900 tabular-nums">
                        ₹{rateSimulation.familyBaseSample.totalPrice} (Advance ₹
                        {rateSimulation.familyBaseSample.advanceRequired})
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Family ({(settings.familyBaseGuests || 0) + 3} guests, 1 hour)</span>
                      <span className="font-semibold text-slate-900 tabular-nums">
                        ₹{rateSimulation.familyExtraSample.totalPrice} (+₹
                        {rateSimulation.familyExtraSample.extraGuestPrice} extra)
                      </span>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-2">
                    <div className="font-semibold text-slate-800">Overstay Billing Examples</div>
                    <div className="text-slate-600 leading-relaxed">
                      <span className="font-medium text-slate-800">Public sessions:</span> 5-minute grace period, then ₹{settings.defaultPublicRate || 0} per guest/hr (2 guests 20 min late ={" "}
                      <span className="font-semibold text-slate-900 tabular-nums">
                        ₹{rateSimulation.publicOverstay20m.projectedCharge}
                      </span>
                      ).
                    </div>
                    <div className="text-slate-600 leading-relaxed">
                      <span className="font-medium text-slate-800">Family private slots:</span> billed in 15-minute increments at ₹{Math.round((settings.defaultFamilyBaseRate || 0) / 4)} each (20 min late ={" "}
                      <span className="font-semibold text-slate-900 tabular-nums">
                        ₹{rateSimulation.privateOverstay20m.projectedCharge}
                      </span>
                      ).
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* 3. Hours & Capacity */}
          {activeSection === "hours" && (() => {
            const { openInvalid, publicEndInvalid, closeInvalid, capInvalid } =
              validationMap.fields;

            return (
              <div className="space-y-5">
                <div className="border-b border-slate-100 pb-4">
                  <h2 className="font-bold text-base text-slate-900">Hours &amp; Capacity</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Public sessions run from Opening to Public Shift End. Private family bookings are open across all operating hours.
                  </p>
                </div>

                {/* Quick Schedule Presets */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-medium text-slate-500">Presets:</span>
                  {[
                    { label: "Standard (9 AM to 11 PM)", open: 9, pubEnd: 16, close: 23, cap: 25 },
                    { label: "Early Morning (6 AM to 11 PM)", open: 6, pubEnd: 15, close: 23, cap: 30 },
                    { label: "Extended Night (8 AM to 12 AM)", open: 8, pubEnd: 17, close: 24, cap: 25 },
                  ].map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() =>
                        setSettings({
                          ...settings,
                          openHour: p.open,
                          publicEndHour: p.pubEnd,
                          closeHour: p.close,
                          maxCapacity: Math.max(p.cap, settings.familyBaseGuests || 1),
                        })
                      }
                      className="px-3 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium transition-colors"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">Pool Opens</label>
                    <input
                      type="number"
                      min={0}
                      max={23}
                      step={1}
                      required
                      value={numVal(settings.openHour)}
                      onChange={(e) => setSettings({ ...settings, openHour: parseNumInput(e.target.value) })}
                      className={`w-full px-3.5 py-2.5 bg-slate-50/80 border rounded-xl text-sm font-semibold tabular-nums text-slate-900 focus:bg-white transition-colors ${
                        openInvalid ? "border-rose-400 bg-rose-50/40" : "border-slate-200"
                      }`}
                    />
                    <span className={`text-xs block mt-1 ${openInvalid ? "text-rose-600 font-medium" : "text-slate-400"}`}>
                      {openInvalid
                        ? `Whole hour 0 to ${Number.isFinite(settings.publicEndHour) ? settings.publicEndHour - 1 : 23}`
                        : formatHour12(settings.openHour)}
                    </span>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Public Shift Ends
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={24}
                      step={1}
                      required
                      value={numVal(settings.publicEndHour)}
                      onChange={(e) =>
                        setSettings({ ...settings, publicEndHour: parseNumInput(e.target.value) })
                      }
                      className={`w-full px-3.5 py-2.5 bg-slate-50/80 border rounded-xl text-sm font-semibold tabular-nums text-slate-900 focus:bg-white transition-colors ${
                        publicEndInvalid ? "border-rose-400 bg-rose-50/40" : "border-slate-200"
                      }`}
                    />
                    <span className={`text-xs block mt-1 ${publicEndInvalid ? "text-rose-600 font-medium" : "text-slate-400"}`}>
                      {publicEndInvalid
                        ? `After opening (${Number.isFinite(settings.openHour) ? settings.openHour : 0}) up to closing (${Number.isFinite(settings.closeHour) ? settings.closeHour : 24})`
                        : formatHour12(settings.publicEndHour)}
                    </span>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Pool Closes
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={24}
                      step={1}
                      required
                      value={numVal(settings.closeHour)}
                      onChange={(e) =>
                        setSettings({ ...settings, closeHour: parseNumInput(e.target.value) })
                      }
                      className={`w-full px-3.5 py-2.5 bg-slate-50/80 border rounded-xl text-sm font-semibold tabular-nums text-slate-900 focus:bg-white transition-colors ${
                        closeInvalid ? "border-rose-400 bg-rose-50/40" : "border-slate-200"
                      }`}
                    />
                    <span className={`text-xs block mt-1 ${closeInvalid ? "text-rose-600 font-medium" : "text-slate-400"}`}>
                      {closeInvalid
                        ? `From public end (${Number.isFinite(settings.publicEndHour) ? settings.publicEndHour : 1}) up to 24`
                        : formatHour12(settings.closeHour)}
                    </span>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Max Capacity
                    </label>
                    <input
                      type="number"
                      min={Math.max(1, Number.isFinite(settings.familyBaseGuests) ? settings.familyBaseGuests : 1)}
                      max={200}
                      step={1}
                      required
                      value={numVal(settings.maxCapacity)}
                      onChange={(e) =>
                        setSettings({ ...settings, maxCapacity: parseNumInput(e.target.value) })
                      }
                      className={`w-full px-3.5 py-2.5 bg-slate-50/80 border rounded-xl text-sm font-semibold tabular-nums text-slate-900 focus:bg-white transition-colors ${
                        capInvalid ? "border-rose-400 bg-rose-50/40" : "border-slate-200"
                      }`}
                    />
                    <span className={`text-xs block mt-1 ${capInvalid ? "text-rose-600 font-medium" : "text-slate-400"}`}>
                      {capInvalid
                        ? `Whole number between ${Math.max(1, Number.isFinite(settings.familyBaseGuests) ? settings.familyBaseGuests : 1)} and 200`
                        : "Public swimmers allowed per hour"}
                    </span>
                  </div>
                </div>

                {/* Visual Day Timeline */}
                <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">Daily Operating Split</span>
                    <span className="text-xs text-slate-500 tabular-nums">
                      {openInvalid || publicEndInvalid || closeInvalid
                        ? "Fix invalid hours to preview schedule"
                        : `${publicHours + familyHours} hours open daily`}
                    </span>
                  </div>
                  {openInvalid || publicEndInvalid || closeInvalid ? (
                    <div className="h-8 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-medium flex items-center justify-center px-3">
                      Check hours: opening must be earlier than public end, and closing cannot exceed 24.
                    </div>
                  ) : (
                    <div className="h-8 rounded-xl overflow-hidden border border-slate-200 flex bg-white text-xs font-semibold">
                      {publicHours > 0 && (
                        <div
                          style={{ width: `${(publicHours / totalOpenHours) * 100}%` }}
                          className="bg-sky-100 text-sky-900 flex items-center justify-center px-2 border-r border-sky-200 truncate"
                        >
                          Public &amp; Family ({publicHours}h): {formatHour12(settings.openHour)} to{" "}
                          {formatHour12(settings.publicEndHour)}
                        </div>
                      )}
                      {familyHours > 0 && (
                        <div
                          style={{ width: `${(familyHours / totalOpenHours) * 100}%` }}
                          className="bg-indigo-100 text-indigo-900 flex items-center justify-center px-2 truncate"
                        >
                          Family Only ({familyHours}h): {formatHour12(settings.publicEndHour)} to{" "}
                          {formatHour12(settings.closeHour)}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* 4. Booking Rules */}
          {activeSection === "rules" && (() => {
            const { holdInvalid, cancelInvalid, rescheduleInvalid } = validationMap.fields;

            return (
              <div className="space-y-5">
                <div className="border-b border-slate-100 pb-4">
                  <h2 className="font-bold text-base text-slate-900">
                    Booking &amp; Policy Rules
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Checkout hold timeouts and self-service cancellation or reschedule cutoff windows.
                  </p>
                </div>

                {/* Quick Rule Presets */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-medium text-slate-500">Presets:</span>
                  {[
                    { label: "Standard (15m hold, 12h cancel, 6h reschedule)", hold: 15, cancel: 12, resched: 6 },
                    { label: "Strict (10m hold, 24h cancel, 12h reschedule)", hold: 10, cancel: 24, resched: 12 },
                    { label: "Flexible (15m hold, 4h cancel, 2h reschedule)", hold: 15, cancel: 4, resched: 2 },
                  ].map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() =>
                        setSettings({
                          ...settings,
                          holdTtlMinutes: p.hold,
                          cancellationCutoffHours: p.cancel,
                          rescheduleCutoffHours: p.resched,
                        })
                      }
                      className="px-3 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium transition-colors"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Slot Hold Timeout (Minutes)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      step={1}
                      required
                      value={numVal(settings.holdTtlMinutes)}
                      onChange={(e) =>
                        setSettings({ ...settings, holdTtlMinutes: parseNumInput(e.target.value) })
                      }
                      className={`w-full px-3.5 py-2.5 bg-slate-50/80 border rounded-xl text-sm font-semibold tabular-nums text-slate-900 focus:bg-white transition-colors ${
                        holdInvalid ? "border-rose-400 bg-rose-50/40" : "border-slate-200"
                      }`}
                    />
                    <span className={`text-xs block mt-1 ${holdInvalid ? "text-rose-600 font-medium" : "text-slate-400"}`}>
                      {holdInvalid
                        ? "Whole number between 1 and 60 minutes."
                        : `Unpaid holds expire after ${settings.holdTtlMinutes} minutes`}
                    </span>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Cancellation Cutoff (Hours)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={168}
                      step={1}
                      required
                      value={numVal(settings.cancellationCutoffHours)}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          cancellationCutoffHours: parseNumInput(e.target.value),
                        })
                      }
                      className={`w-full px-3.5 py-2.5 bg-slate-50/80 border rounded-xl text-sm font-semibold tabular-nums text-slate-900 focus:bg-white transition-colors ${
                        cancelInvalid ? "border-rose-400 bg-rose-50/40" : "border-slate-200"
                      }`}
                    />
                    <span className={`text-xs block mt-1 ${cancelInvalid ? "text-rose-600 font-medium" : "text-slate-400"}`}>
                      {cancelInvalid
                        ? "Whole number between 0 and 168 hours."
                        : settings.cancellationCutoffHours === 0
                        ? "Allowed anytime before slot start"
                        : `Closed within ${settings.cancellationCutoffHours} hours of slot start`}
                    </span>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      Reschedule Cutoff (Hours)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={Math.min(168, Math.max(0, Number.isFinite(settings.cancellationCutoffHours) ? settings.cancellationCutoffHours : 168))}
                      step={1}
                      required
                      value={numVal(settings.rescheduleCutoffHours)}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          rescheduleCutoffHours: parseNumInput(e.target.value),
                        })
                      }
                      className={`w-full px-3.5 py-2.5 bg-slate-50/80 border rounded-xl text-sm font-semibold tabular-nums text-slate-900 focus:bg-white transition-colors ${
                        rescheduleInvalid ? "border-rose-400 bg-rose-50/40" : "border-slate-200"
                      }`}
                    />
                    <span className={`text-xs block mt-1 ${rescheduleInvalid ? "text-rose-600 font-medium" : "text-slate-400"}`}>
                      {rescheduleInvalid
                        ? `Whole number up to ${Math.min(168, Math.max(0, Number.isFinite(settings.cancellationCutoffHours) ? settings.cancellationCutoffHours : 168))} hours (cannot exceed cancellation cutoff).`
                        : settings.rescheduleCutoffHours === 0
                        ? "Allowed anytime before slot start"
                        : `Up to ${settings.cancellationCutoffHours} hours cancellation window`}
                    </span>
                  </div>
                </div>

                <p className="text-xs text-slate-500 pt-1">
                  Unpaid checkout slots stay reserved for <strong className="text-slate-700">{settings.holdTtlMinutes || 0} minutes</strong>. Customers can self-cancel up to <strong className="text-slate-700">{settings.cancellationCutoffHours || 0} hours</strong> and reschedule up to <strong className="text-slate-700">{settings.rescheduleCutoffHours || 0} hours</strong> before slot start.
                </p>
              </div>
            );
          })()}

          {/* 5. Counter Add-ons & Inventory */}
          {activeSection === "addons" && (
            <AddonCatalogManager
              addonCatalog={addonCatalog}
              onReload={reloadAddons}
              onFeedback={setFeedback}
            />
          )}

          {/* 6. Receipts & Gateways */}
          {activeSection === "receipts" && (
            <div className="space-y-5">
              <div className="border-b border-slate-100 pb-4">
                <h2 className="font-bold text-base text-slate-900">
                  80mm Thermal Receipts &amp; Notification Gateways
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Customize the printed slip footer note and verify SMS, WhatsApp and email delivery status.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Left: Receipt Footer + Gateway Diagnostics */}
                <div className="lg:col-span-7 space-y-4 text-xs">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="font-semibold text-slate-700">
                        Receipt Footer Notice
                      </label>
                      <span
                        className={`text-xs tabular-nums ${
                          validationMap.fields.receiptFooterInvalid
                            ? "text-rose-600 font-semibold"
                            : "text-slate-400"
                        }`}
                      >
                        {settings.receiptFooter.length} / 240
                      </span>
                    </div>
                    <textarea
                      rows={3}
                      maxLength={240}
                      value={settings.receiptFooter}
                      onChange={(e) =>
                        setSettings({ ...settings, receiptFooter: e.target.value })
                      }
                      placeholder={DEFAULT_RECEIPT_FOOTER}
                      className={`w-full px-3.5 py-2.5 bg-slate-50/80 border rounded-xl text-sm font-medium text-slate-800 focus:bg-white transition-colors ${
                        validationMap.fields.receiptFooterInvalid
                          ? "border-rose-400 bg-rose-50/40"
                          : "border-slate-200"
                      }`}
                    />
                    <p className="text-xs text-slate-400 mt-1">
                      Leave blank to use default safety and thank-you lines on printed receipts.
                    </p>
                  </div>

                  {/* Notification Gateways Read-only Status */}
                  <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-800 inline-flex items-center gap-1.5">
                        <Bell className="w-3.5 h-3.5 text-[#245bcb]" />
                        Messaging Gateway Status
                      </span>
                      <span className="text-xs text-slate-400">Configured via environment</span>
                    </div>

                    {gatewayStatus ? (
                      <div className="space-y-2">
                        {[
                          {
                            label: "WhatsApp",
                            provider: gatewayStatus.whatsappProvider,
                            live: gatewayStatus.whatsappConfigured,
                          },
                          {
                            label: "SMS (OTP & Pass)",
                            provider: gatewayStatus.smsProvider,
                            live: gatewayStatus.smsConfigured,
                          },
                          {
                            label: "Email",
                            provider: gatewayStatus.emailProvider,
                            live: gatewayStatus.emailConfigured,
                          },
                        ].map((gw) => (
                          <div
                            key={gw.label}
                            className="flex items-center justify-between bg-white px-3.5 py-2.5 rounded-xl border border-slate-200/80"
                          >
                            <div>
                              <span className="font-semibold text-slate-800">{gw.label}</span>
                              <span className="ml-2 text-xs text-slate-500">
                                ({gw.provider})
                              </span>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-lg text-xs font-medium border ${
                                gw.live
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : "bg-amber-50 text-amber-700 border-amber-200"
                              }`}
                            >
                              {gw.live ? "Live" : "Simulated"}
                            </span>
                          </div>
                        ))}
                        <div className="text-xs text-slate-500 pt-1">
                          Public pass origin:{" "}
                          <span className="font-medium text-slate-700">{gatewayStatus.appUrl}</span>
                        </div>
                      </div>
                    ) : (
                      <div className="text-slate-400">Gateway diagnostics unavailable for this role.</div>
                    )}
                  </div>
                </div>

                {/* Right: Live 72mm Thermal Preview */}
                <div className="lg:col-span-5 flex flex-col items-center p-4 rounded-2xl bg-slate-100/80 border border-slate-200/80">
                  <div className="text-xs font-semibold text-slate-600 mb-3">
                    Receipt Preview (80mm)
                  </div>
                  <div className="w-full overflow-x-auto flex justify-center">
                    <ThermalReceiptPaper
                      id="settings-thermal-preview"
                      slip={SAMPLE_SLIP}
                      facility={{
                        poolName: settings.poolName,
                        address: settings.address,
                        contactPhone: settings.contactPhone,
                        receiptFooter: settings.receiptFooter || DEFAULT_RECEIPT_FOOTER,
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 7. Public Gallery & Homepage Media */}
          {activeSection === "gallery" && (
            <div className="space-y-6">
              <SiteMediaManager
                media={siteMedia}
                onChange={syncSiteMedia}
                onFeedback={setFeedback}
              />

              <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="font-bold text-base text-slate-900">
                    Public Gallery Photos ({galleryPhotos.length})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Manage photos displayed on the public landing page gallery.
                  </p>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <Link
                    href="/#gallery"
                    target="_blank"
                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    View site
                  </Link>

                  {confirmResetGallery ? (
                    <div className="inline-flex items-center gap-1.5 bg-rose-50 border border-rose-200 rounded-xl px-2.5 py-1 text-xs">
                      <span className="font-medium text-rose-700">Reset to defaults?</span>
                      <button
                        type="button"
                        onClick={handleResetDefaults}
                        className="px-2 py-0.5 bg-rose-600 text-white rounded-lg font-medium"
                      >
                        Yes
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmResetGallery(false)}
                        className="px-2 py-0.5 text-slate-600 font-medium"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmResetGallery(true)}
                      className="px-3 py-1.5 border border-slate-200 text-slate-600 hover:bg-slate-50 rounded-xl text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Reset defaults
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleOpenAddPhoto}
                    className="px-3.5 py-1.5 bg-[#245bcb] hover:bg-[#184ba9] text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add photo
                  </button>
                </div>
              </div>

              {/* Category Filter */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
                {GALLERY_CATEGORIES.map((cat) => {
                  const count =
                    cat.id === "ALL"
                      ? galleryPhotos.length
                      : galleryPhotos.filter((p) => p.category === cat.id).length;
                  const isSelected = galleryFilter === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setGalleryFilter(cat.id)}
                      className={`px-3 py-1.5 rounded-xl font-medium whitespace-nowrap text-xs flex items-center gap-1.5 ${
                        isSelected
                          ? "bg-[#245bcb] text-white"
                          : "bg-slate-100 hover:bg-slate-200 text-slate-600"
                      }`}
                    >
                      <span>{cat.label}</span>
                      <span
                        className={`text-xs px-1.5 rounded-md tabular-nums ${
                          isSelected ? "bg-white/20 text-white" : "bg-white text-slate-500"
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {filteredPhotos.length === 0 ? (
                <div className="p-10 text-center bg-slate-50 border border-dashed border-slate-200 rounded-2xl space-y-2.5">
                  <Images className="w-8 h-8 text-slate-300 mx-auto" />
                  <p className="font-medium text-xs text-slate-700">No photos in this category</p>
                  <button
                    type="button"
                    onClick={handleOpenAddPhoto}
                    className="px-3.5 py-1.5 bg-[#245bcb] text-white text-xs font-semibold rounded-xl"
                  >
                    Add photo
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {filteredPhotos.map((photo) => {
                    const globalIdx = galleryPhotos.findIndex((p) => p.id === photo.id);
                    const isConfirmingDelete = confirmDeletePhotoId === photo.id;
                    return (
                      <div
                        key={photo.id}
                        className="admin-card overflow-hidden flex flex-col justify-between"
                      >
                        <div className="relative aspect-[16/10] bg-slate-100 overflow-hidden">
                          <img
                            src={photo.src}
                            alt={photo.title}
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              (e.target as HTMLImageElement).src =
                                "https://images.unsplash.com/photo-1576013551627-0cc20b96c2a7?auto=format&fit=crop&w=800&q=80";
                            }}
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-slate-900/60 via-transparent to-black/20" />
                          <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between">
                            <span className="text-xs font-semibold px-2 py-0.5 rounded-lg bg-white/95 text-slate-800">
                              {photo.categoryLabel || photo.category}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleToggleFeatured(photo.id)}
                                className={`p-1 rounded-lg ${
                                  photo.isFeatured
                                    ? "bg-amber-400 text-slate-900"
                                    : "bg-black/40 text-white/80 hover:text-white"
                                }`}
                                title="Toggle featured highlight"
                              >
                                <Star className="w-3.5 h-3.5 fill-current" />
                              </button>
                              <span className="bg-black/50 text-white text-xs tabular-nums px-1.5 py-0.5 rounded-lg">
                                #{globalIdx + 1}
                              </span>
                            </div>
                          </div>
                          <div className="absolute bottom-2.5 left-3 right-3 text-white font-semibold text-xs truncate">
                            {photo.title}
                          </div>
                        </div>

                        <div className="p-3.5 space-y-2.5 flex-1 flex flex-col justify-between">
                          <p className="text-xs text-slate-500 line-clamp-2">
                            {photo.desc || "No description provided."}
                          </p>
                          <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleMovePhoto(photo.id, "up")}
                                disabled={globalIdx === 0}
                                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                              >
                                <MoveUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleMovePhoto(photo.id, "down")}
                                disabled={globalIdx === galleryPhotos.length - 1}
                                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                              >
                                <MoveDown className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            {isConfirmingDelete ? (
                              <div className="flex items-center gap-1.5 text-xs">
                                <button
                                  type="button"
                                  onClick={() => handleDeletePhoto(photo.id)}
                                  className="px-2.5 py-1 bg-rose-600 text-white rounded-lg font-medium"
                                >
                                  Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeletePhotoId(null)}
                                  className="px-2 py-1 text-slate-500 font-medium"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditPhoto(photo.id)}
                                  className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium rounded-lg text-xs inline-flex items-center gap-1"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeletePhotoId(photo.id)}
                                  className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg"
                                  title="Delete photo"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              </div>
            </div>
          )}

          {/* 8. Public FAQs */}
          {activeSection === "faqs" && (
            <FaqSettingsManager
              faqs={faqItems}
              defaultParams={buildFaqTemplateParamsFromSettings(settings)}
              onChange={syncFaqs}
              onFeedback={setFeedback}
            />
          )}

          {/* 9. Maintenance, Backup & Audit */}
          {activeSection === "system" && (
            <div className="space-y-6">
              {/* Maintenance Lockout */}
              <div className="space-y-3">
                <div className="border-b border-slate-100 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="font-bold text-base text-slate-900">
                      Emergency Maintenance Mode
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Temporarily pauses online booking, slot holds, walk-ins and member check-ins.
                    </p>
                  </div>
                  {settings.maintenanceMode && (
                    <span className="px-2.5 py-1 rounded-xl text-xs font-semibold border bg-rose-50 text-rose-700 border-rose-200 self-start">
                      Lockout active
                    </span>
                  )}
                </div>

                <label
                  className={`flex items-center gap-3 p-3.5 rounded-2xl border cursor-pointer text-xs transition-colors ${
                    settings.maintenanceMode
                      ? "bg-rose-50/70 border-rose-200"
                      : "bg-slate-50/80 border-slate-200"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={settings.maintenanceMode}
                    onChange={(e) =>
                      setSettings({ ...settings, maintenanceMode: e.target.checked })
                    }
                    className="w-4 h-4 rounded text-rose-600"
                  />
                  <span className="font-semibold text-slate-900">
                    Enable emergency maintenance lockout
                  </span>
                </label>

                {settings.maintenanceMode &&
                  operationalImpact &&
                  (operationalImpact.activeInPoolCount > 0 ||
                    operationalImpact.upcomingBookingsCount > 0) && (
                    <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold">Live facility impact</div>
                        <div className="text-xs text-amber-800 mt-0.5">
                          Currently{" "}
                          <strong className="tabular-nums">
                            {operationalImpact.activeInPoolCount}
                          </strong>{" "}
                          active swimmer sessions in pool and{" "}
                          <strong className="tabular-nums">
                            {operationalImpact.upcomingBookingsCount}
                          </strong>{" "}
                          confirmed or held bookings for upcoming dates. Existing passes remain viewable in Bookings Lookup.
                        </div>
                      </div>
                    </div>
                  )}

                <div className="text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="font-semibold text-slate-700">
                      Customer Downtime Message{" "}
                      {settings.maintenanceMode && <span className="text-rose-600">*</span>}
                    </label>
                    <span
                      className={`text-xs tabular-nums ${
                        validationMap.fields.maintenanceMessageInvalid
                          ? "text-rose-600 font-semibold"
                          : "text-slate-400"
                      }`}
                    >
                      {settings.maintenanceMessage.length} / 280
                      {validationMap.fields.maintenanceMessageInvalid && " (minimum 5 characters)"}
                    </span>
                  </div>

                  {/* Quick Downtime Notice Templates */}
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      {
                        label: "Chlorination & filter service",
                        text: "Pool is closed today for scheduled chlorination and filtration service.",
                      },
                      {
                        label: "Water treatment",
                        text: "Temporary maintenance closure for water treatment. Online booking resumes tomorrow.",
                      },
                      {
                        label: "Pump & electrical service",
                        text: "Facility closed temporarily for electrical and pump servicing. Please call reception.",
                      },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() =>
                          setSettings({ ...settings, maintenanceMessage: preset.text })
                        }
                        className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700 transition-colors"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  <textarea
                    rows={2}
                    maxLength={280}
                    value={settings.maintenanceMessage}
                    onChange={(e) =>
                      setSettings({ ...settings, maintenanceMessage: e.target.value })
                    }
                    placeholder="e.g. Pool is closed today for scheduled chlorination and filter service."
                    className={`w-full px-3.5 py-2.5 bg-slate-50/80 border rounded-xl text-sm font-medium text-slate-900 focus:bg-white transition-colors ${
                      validationMap.fields.maintenanceMessageInvalid
                        ? "border-rose-400 bg-rose-50/40"
                        : "border-slate-200"
                    }`}
                  />
                </div>

                {settings.maintenanceMode && (
                  <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-1.5">
                    <div className="text-xs font-semibold text-slate-500">
                      Customer booking page preview
                    </div>
                    <div className="p-3 rounded-xl bg-white border border-rose-200 text-xs space-y-1">
                      <div className="font-semibold text-rose-700 flex items-center gap-1.5">
                        <ShieldAlert className="w-4 h-4 shrink-0" />
                        <span>{settings.poolName} - Temporarily Closed for Maintenance</span>
                      </div>
                      <p className="text-slate-600 text-xs">
                        {settings.maintenanceMessage.trim() ||
                          "Enter a customer notice message above (minimum 5 characters)."}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Backup Exports */}
              <div className="space-y-3 pt-4 border-t border-slate-100">
                <div>
                  <h3 className="font-bold text-sm text-slate-900">
                    Backup &amp; Archive Exports
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Download snapshots of configuration, add-ons, bookings and expenses.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <button
                    type="button"
                    disabled={exportingScope !== null}
                    onClick={() => handleExportBackup("settings")}
                    className="p-3.5 rounded-2xl border border-slate-200 hover:border-[#245bcb] hover:bg-sky-50/40 text-left flex items-center justify-between gap-2 transition-colors"
                  >
                    <div>
                      <div className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
                        <FileJson className="w-4 h-4 text-[#245bcb]" />
                        Config Backup (JSON)
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Settings, add-ons and plans
                      </div>
                    </div>
                    <Download className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>

                  <button
                    type="button"
                    disabled={exportingScope !== null}
                    onClick={() => handleExportBackup("bookings")}
                    className="p-3.5 rounded-2xl border border-slate-200 hover:border-[#245bcb] hover:bg-sky-50/40 text-left flex items-center justify-between gap-2 transition-colors"
                  >
                    <div>
                      <div className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
                        <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                        Bookings Archive (CSV)
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Up to 5,000 recent records
                      </div>
                    </div>
                    <Download className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>

                  <button
                    type="button"
                    disabled={exportingScope !== null}
                    onClick={() => handleExportBackup("expenses")}
                    className="p-3.5 rounded-2xl border border-slate-200 hover:border-[#245bcb] hover:bg-sky-50/40 text-left flex items-center justify-between gap-2 transition-colors"
                  >
                    <div>
                      <div className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
                        <FileSpreadsheet className="w-4 h-4 text-amber-600" />
                        Expenses Archive (CSV)
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Operating costs and bills
                      </div>
                    </div>
                    <Download className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                </div>
              </div>

              {/* System Audit Trail */}
              <div className="space-y-3 pt-4 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-bold text-sm text-slate-900">Recent Audit Logs</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Settings updates, catalog edits and backup downloads
                    </p>
                  </div>
                  <Link
                    href="/admin/audit-logs"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#245bcb] hover:underline"
                  >
                    Open full audit log
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Link>
                </div>
                <AuditLogsView showHeader={false} />
              </div>
            </div>
          )}

          {/* Unified Save Footer (Config sections only) */}
          {showSaveFooter && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-100">
              <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                {liveValidation.error ? (
                  <>
                    <span className="text-rose-600 font-medium">{liveValidation.error}</span>
                    {validationMap.firstInvalidSection &&
                      validationMap.firstInvalidSection !== activeSection && (
                        <button
                          type="button"
                          onClick={() => setActiveSection(validationMap.firstInvalidSection!)}
                          className="px-2.5 py-1 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold text-xs"
                        >
                          Go to{" "}
                          {sections.find((s) => s.id === validationMap.firstInvalidSection)?.label}
                        </button>
                      )}
                  </>
                ) : isDirty ? (
                  <span className="text-amber-700 font-medium">
                    You have unsaved configuration changes.
                  </span>
                ) : (
                  <span>Changes apply immediately across booking and counter screens.</span>
                )}
              </div>
              <button
                type="submit"
                disabled={saving || Boolean(liveValidation.error)}
                className="bg-[#245bcb] hover:bg-[#184ba9] disabled:opacity-50 text-white font-semibold px-5 py-2.5 rounded-xl text-xs inline-flex items-center justify-center gap-2 shrink-0"
              >
                <Save className="w-4 h-4" />
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          )}
        </div>
      </form>

      {/* Confirm Settings Diff Dialog (old -> new) */}
      {confirmSaveOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white w-full max-w-lg rounded-2xl p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 shrink-0">
              <div>
                <h3 className="font-bold text-base text-slate-900">Confirm Settings Update</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Review live configuration changes before publishing ({settingDiffs.length} field{settingDiffs.length === 1 ? "" : "s"}).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmSaveOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto flex-1 space-y-2 text-xs">
              {settingDiffs.length === 0 ? (
                <p className="text-slate-500">Save current settings configuration?</p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {settingDiffs.map((d) => (
                    <div key={d.label} className="p-3 bg-slate-50/70 space-y-1">
                      <span className="font-bold text-slate-900 block">{d.label}</span>
                      <div className="flex items-center gap-2 flex-wrap tabular-nums">
                        <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 line-through">
                          {d.oldVal}
                        </span>
                        <span className="text-slate-400">&rarr;</span>
                        <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                          {d.newVal}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 shrink-0">
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmSaveOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs"
              >
                Back to Edit
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => commitSaveSettings()}
                className="px-4 py-2 rounded-xl bg-[#245bcb] hover:bg-[#184ba9] text-white font-semibold text-xs"
              >
                {saving ? "Saving..." : "Confirm & Apply Live"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Gallery Photo Modal */}
      {isPhotoModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div
            className="bg-white w-full max-w-xl rounded-2xl p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto"
            role="dialog"
            aria-modal="true"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-bold text-base text-slate-900">
                  {editingPhotoIndex !== null ? "Edit Gallery Photo" : "Add Gallery Photo"}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Shown in the homepage gallery section.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsPhotoModalOpen(false)}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {photoError && (
              <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                {photoError}
              </div>
            )}

            {/* Sample Photo Templates */}
            <div className="bg-slate-50/80 p-3.5 rounded-2xl border border-slate-200/80 space-y-2">
              <span className="text-xs font-semibold text-slate-600 block">
                Sample templates
              </span>
              <div className="flex flex-wrap gap-1.5">
                {DEFAULT_GALLERY_PHOTOS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      setPhotoForm({
                        ...preset,
                        id: photoForm.id || `gal-${Date.now()}`,
                      })
                    }
                    className="px-2.5 py-1 bg-white hover:bg-sky-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700"
                  >
                    {preset.categoryLabel}: {preset.title.split(" ")[0]}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Photo Title <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={photoForm.title}
                  onChange={(e) => setPhotoForm({ ...photoForm, title: e.target.value })}
                  placeholder="e.g. Main Swimming Pool"
                  className="w-full px-3.5 py-2.5 bg-slate-50/80 border border-slate-200 rounded-xl font-medium"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Category</label>
                  <select
                    value={photoForm.category}
                    onChange={(e) => {
                      const cat = e.target.value as GalleryPhotoItem["category"];
                      const labelMap: Record<string, string> = {
                        POOL: "Main Pool",
                        KIDS: "Kids Pool",
                        LOUNGE: "Lounge Area",
                        FACILITIES: "Facilities",
                        SAFETY: "Water Safety",
                      };
                      setPhotoForm({
                        ...photoForm,
                        category: cat,
                        categoryLabel: labelMap[cat] || cat,
                      });
                    }}
                    className="w-full px-3.5 py-2.5 bg-slate-50/80 border border-slate-200 rounded-xl font-medium"
                  >
                    <option value="POOL">Main Pool (POOL)</option>
                    <option value="KIDS">Kids Pool (KIDS)</option>
                    <option value="LOUNGE">Lounge Area (LOUNGE)</option>
                    <option value="FACILITIES">Facilities &amp; Lockers (FACILITIES)</option>
                    <option value="SAFETY">Water &amp; Safety (SAFETY)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Badge Label</label>
                  <input
                    type="text"
                    value={photoForm.categoryLabel}
                    onChange={(e) =>
                      setPhotoForm({ ...photoForm, categoryLabel: e.target.value })
                    }
                    placeholder="e.g. Lockers, Main Pool"
                    className="w-full px-3.5 py-2.5 bg-slate-50/80 border border-slate-200 rounded-xl font-medium"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold text-slate-700">
                    Image URL or Upload <span className="text-rose-500">*</span>
                  </label>
                  <label className="px-2.5 py-1 bg-white hover:border-[#245bcb] hover:text-[#245bcb] text-slate-700 border border-slate-200 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors">
                    <Upload className="w-3 h-3" />
                    <span>Upload photo</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (!file) return;
                        try {
                          setPhotoError(null);
                          const compressed = await compressImageFile(file, {
                            maxWidth: 1280,
                            maxHeight: 800,
                            squareCrop: false,
                            maxDataUrlLength: 440_000,
                          });
                          setPhotoForm((prev) => ({ ...prev, src: compressed }));
                        } catch (err: any) {
                          setPhotoError(err?.message || "Failed to process selected photo.");
                        }
                      }}
                    />
                  </label>
                </div>
                {photoForm.src.trim().startsWith("data:image/") ? (
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-700 font-medium">
                    <span>Custom photo uploaded &amp; optimized</span>
                    <button
                      type="button"
                      onClick={() => setPhotoForm({ ...photoForm, src: "" })}
                      className="text-emerald-800 hover:text-rose-700 font-semibold"
                    >
                      Clear
                    </button>
                  </div>
                ) : (
                  <input
                    type="url"
                    value={photoForm.src}
                    onChange={(e) => setPhotoForm({ ...photoForm, src: e.target.value })}
                    placeholder="https://... or /images/..."
                    className={`w-full px-3.5 py-2.5 bg-slate-50/80 border rounded-xl font-medium ${
                      photoForm.src && !isValidGalleryImageUrl(photoForm.src)
                        ? "border-rose-400 bg-rose-50/40"
                        : "border-slate-200"
                    }`}
                  />
                )}
                {isValidGalleryImageUrl(photoForm.src) && (
                  <div className="mt-2 rounded-2xl overflow-hidden border border-slate-200 aspect-[16/9] max-h-40 bg-slate-100">
                    <img
                      src={photoForm.src.trim()}
                      alt={photoForm.title || "Gallery preview"}
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={photoForm.desc}
                  onChange={(e) => setPhotoForm({ ...photoForm, desc: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-slate-50/80 border border-slate-200 rounded-xl"
                />
              </div>

              <label className="flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={photoForm.isFeatured || false}
                  onChange={(e) =>
                    setPhotoForm({ ...photoForm, isFeatured: e.target.checked })
                  }
                  className="w-4 h-4 rounded text-[#245bcb]"
                />
                Mark as featured photo
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsPhotoModalOpen(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium rounded-xl text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSavePhotoModal}
                className="px-4 py-2 bg-[#245bcb] hover:bg-[#184ba9] text-white font-semibold rounded-xl text-xs"
              >
                {editingPhotoIndex !== null ? "Apply changes" : "Add to draft"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
