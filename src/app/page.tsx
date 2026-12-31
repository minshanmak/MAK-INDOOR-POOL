"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { sanitizeIndianPhoneInput } from "@/lib/phone";
import { DEFAULT_GALLERY_PHOTOS, GalleryPhotoItem } from "@/lib/default-gallery";
import { FAQ_CATEGORIES, FaqItem, getDefaultFaqs } from "@/lib/default-faqs";
import { DEFAULT_SITE_MEDIA, getYouTubeEmbedUrl, SiteMediaConfig } from "@/lib/site-media";
import {
  DEFAULT_FACILITY_BRANDING,
  toTelHref,
  toWhatsAppHref,
} from "@/lib/settings-validation";
import {
  Waves,
  ShieldCheck,
  Calendar,
  Clock,
  Users,
  Users2,
  ArrowRight,
  Droplets,
  Layers,
  Image as ImageIcon,
  Play,
  CheckCircle2,
  Lock,
  Sparkles,
  Calculator,
  MapPin,
  Phone,
  Mail,
  Send,
  HelpCircle,
  ChevronDown,
  X,
  ChevronLeft,
  ChevronRight,
  MessageCircle,
  AlertCircle,
  RefreshCw,
  XCircle,
  LifeBuoy,
  ArrowDown,
} from "lucide-react";

export default function HomePage() {
  // Video Modal State
  const [isPlayingVideo, setIsPlayingVideo] = useState(false);

  // Gallery State & Lightbox
  const [activeGalleryTab, setActiveGalleryTab] = useState("ALL");
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  // Interactive Pricing Calculator State
  const [calcType, setCalcType] = useState<"FAMILY" | "PUBLIC">("FAMILY");
  const [calcGuests, setCalcGuests] = useState(12);
  const [calcHours, setCalcHours] = useState(1);

  // FAQ State
  const [faqCategory, setFaqCategory] = useState("ALL");
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [customFaqs, setCustomFaqs] = useState<FaqItem[] | null>(null);

  // Contact Form State
  const [contactForm, setContactForm] = useState({
    name: "",
    phone: "",
    subject: "Family Booking",
    message: "",
  });
  const [contactSubmitted, setContactSubmitted] = useState(false);
  const [contactSubmitting, setContactSubmitting] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);
  const [contactTicket, setContactTicket] = useState<string | null>(null);

  // Dynamic Gallery Photos & Pool Settings State from Server
  const [galleryPhotos, setGalleryPhotos] = useState<GalleryPhotoItem[]>(DEFAULT_GALLERY_PHOTOS);
  const [galleryLoading, setGalleryLoading] = useState<boolean>(true);
  const [siteMedia, setSiteMedia] = useState<SiteMediaConfig>(DEFAULT_SITE_MEDIA);
  const [poolCapacity, setPoolCapacity] = useState<number>(25);
  const [configLoaded, setConfigLoaded] = useState<boolean>(false);
  const [configFailed, setConfigFailed] = useState<boolean>(false);
  const [poolPricing, setPoolPricing] = useState({
    publicRate: 0,
    familyBaseRate: 0,
    familyBaseGuests: 12,
    familyExtraRate: 0,
    familyAdvanceAmount: 0,
    openHour: 9,
    publicEndHour: 16,
    closeHour: 23,
    holdTtlMinutes: 15,
    cancellationCutoffHours: 12,
    rescheduleCutoffHours: 6,
    maintenanceMode: false,
    maintenanceMessage: null as string | null,
    poolName: DEFAULT_FACILITY_BRANDING.poolName,
    address: DEFAULT_FACILITY_BRANDING.address,
    contactPhone: DEFAULT_FACILITY_BRANDING.contactPhone,
    contactEmail: DEFAULT_FACILITY_BRANDING.contactEmail,
  });

  useEffect(() => {
    fetch("/api/gallery")
      .then((res) => res.json())
      .then((data) => {
        if (data?.photos && Array.isArray(data.photos) && data.photos.length > 0) {
          setGalleryPhotos(data.photos);
        }
        if (data?.maxCapacity) {
          setPoolCapacity(data.maxCapacity);
        }
      })
      .catch((err) => console.error("Gallery fetch error:", err))
      .finally(() => setGalleryLoading(false));

    fetch("/api/pool-config")
      .then(async (res) => {
        const cfg = await res.json().catch(() => ({}));
        if (!res.ok || !cfg || cfg.error || typeof cfg.defaultPublicRate !== "number") {
          throw new Error("Config unavailable");
        }
        if (cfg.maxCapacity) {
          setPoolCapacity(cfg.maxCapacity);
        }
        setPoolPricing({
          publicRate: cfg.defaultPublicRate,
          familyBaseRate: cfg.defaultFamilyBaseRate,
          familyBaseGuests: cfg.familyBaseGuests,
          familyExtraRate: cfg.familyExtraRate,
          familyAdvanceAmount: cfg.familyAdvanceAmount,
          openHour: cfg.openHour,
          publicEndHour: cfg.publicEndHour,
          closeHour: cfg.closeHour,
          holdTtlMinutes: cfg.holdTtlMinutes,
          cancellationCutoffHours: cfg.cancellationCutoffHours,
          rescheduleCutoffHours: cfg.rescheduleCutoffHours,
          maintenanceMode: Boolean(cfg.maintenanceMode),
          maintenanceMessage: cfg.maintenanceMessage || null,
          poolName: cfg.poolName || DEFAULT_FACILITY_BRANDING.poolName,
          address: cfg.address || DEFAULT_FACILITY_BRANDING.address,
          contactPhone: cfg.contactPhone || DEFAULT_FACILITY_BRANDING.contactPhone,
          contactEmail: cfg.contactEmail || DEFAULT_FACILITY_BRANDING.contactEmail,
        });
        if (Array.isArray(cfg.faqs) && cfg.faqs.length > 0) {
          setCustomFaqs(cfg.faqs);
        }
        if (cfg.siteMedia) {
          setSiteMedia({ ...DEFAULT_SITE_MEDIA, ...cfg.siteMedia });
        }
        setConfigLoaded(true);
      })
      .catch(() => {
        setConfigFailed(true);
      });
  }, []);

  const filteredGallery =
    activeGalleryTab === "ALL"
      ? galleryPhotos
      : galleryPhotos.filter((p) => p.category === activeGalleryTab);

  useEffect(() => {
    if (calcGuests > poolCapacity) {
      setCalcGuests(poolCapacity);
    }
  }, [poolCapacity, calcGuests]);

  const formatHour12 = (h: number) => {
    const norm = ((h % 24) + 24) % 24;
    const period = norm >= 12 ? "PM" : "AM";
    const hr = norm % 12 === 0 ? 12 : norm % 12;
    return `${hr}:00 ${period}`;
  };
  const formatHourShort = (h: number) => {
    const norm = ((h % 24) + 24) % 24;
    const period = norm >= 12 ? "PM" : "AM";
    const hr = norm % 12 === 0 ? 12 : norm % 12;
    return `${hr} ${period}`;
  };
  const publicHoursLabel = `${formatHour12(poolPricing.openHour)} – ${formatHour12(poolPricing.publicEndHour)}`;
  const fullHoursLabel = `${formatHour12(poolPricing.openHour)} – ${formatHour12(poolPricing.closeHour)}`;
  const fullDayShortLabel = `${formatHourShort(poolPricing.openHour)} – ${formatHourShort(poolPricing.closeHour)}`;

  // Pricing Calculations (synced live from PoolSetting)
  const familyBaseTotal = calcHours * poolPricing.familyBaseRate;
  const extraGuests = Math.max(0, calcGuests - poolPricing.familyBaseGuests);
  const extraPrice = extraGuests * poolPricing.familyExtraRate * calcHours;
  const familyTotalPrice = familyBaseTotal + extraPrice;

  const publicTotalPrice = calcGuests * calcHours * poolPricing.publicRate;
  const isFamilyMode = calcType === "FAMILY";
  const totalPrice = isFamilyMode ? familyTotalPrice : publicTotalPrice;
  const advanceRequired = isFamilyMode
    ? Math.min(poolPricing.familyAdvanceAmount, familyTotalPrice)
    : publicTotalPrice;
  const balanceAtCounter = Math.max(0, totalPrice - advanceRequired);

  // FAQ Data (uses Admin-configured FAQs when saved, else dynamic defaults)
  const faqs =
    customFaqs ??
    getDefaultFaqs({
      publicHoursLabel,
      fullHoursLabel,
      publicRate: poolPricing.publicRate,
      poolCapacity,
      familyBaseRate: poolPricing.familyBaseRate,
      familyBaseGuests: poolPricing.familyBaseGuests,
      familyExtraRate: poolPricing.familyExtraRate,
      familyAdvanceAmount: poolPricing.familyAdvanceAmount,
      holdTtlMinutes: poolPricing.holdTtlMinutes,
      rescheduleCutoffHours: poolPricing.rescheduleCutoffHours,
    });

  const filteredFaqs =
    faqCategory === "ALL"
      ? faqs
      : faqs.filter((f) => f.category === faqCategory);

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactForm.name.trim() || !contactForm.phone.trim()) return;
    setContactSubmitting(true);
    setContactError(null);
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: contactForm.name.trim(),
          phone: contactForm.phone.trim(),
          category: contactForm.subject,
          message: contactForm.message.trim() || `${contactForm.subject} enquiry`,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Unable to send enquiry.");
      }
      setContactTicket(json.ticketNumber || null);
      setContactSubmitted(true);
    } catch (err: any) {
      setContactError(err.message || "Unable to submit enquiry right now.");
    } finally {
      setContactSubmitting(false);
    }
  };

  return (
    <div className="bg-[#F0F5FA] text-slate-800 space-y-12 sm:space-y-16 lg:space-y-20 pb-16 sm:pb-20 overflow-x-clip scroll-smooth">
      {/* =========================================================================
          1. HERO SECTION (#home) - Haven-Style Centered Minimalist Glass Aesthetic
         ========================================================================= */}
      <section
        id="home"
        className="scroll-mt-24 relative min-h-[520px] sm:min-h-[650px] lg:min-h-[760px] pt-20 sm:pt-32 lg:pt-36 pb-10 sm:pb-16 flex flex-col justify-between items-center overflow-hidden bg-gradient-to-b from-[#061830] via-[#0a2748] to-[#061426] text-center"
      >
        {/* Background Video (Real M.A.K Indoor Pool Footage) - Crystal Clear High Vibrancy */}
        <video
          key={siteMedia.heroVideoUrl}
          src={siteMedia.heroVideoUrl}
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          poster={siteMedia.heroPosterUrl}
          className="absolute inset-0 w-full h-full object-cover object-center brightness-[1.02] contrast-[1.03] saturate-[1.05] will-change-transform transform-gpu select-none pointer-events-none"
        />

        {/* Minimal Gradient Scrim (Keeps pool water crystal clear & vibrant while ensuring text contrast) */}
        <div className="absolute inset-0 bg-gradient-to-b from-black/35 via-black/15 to-slate-950/75 pointer-events-none" />
        <div className="absolute inset-0 bg-radial from-transparent via-transparent to-black/40 pointer-events-none" />

        <div className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 my-auto space-y-5 sm:space-y-6 w-full flex flex-col items-center">
          {/* Top Pill Badge (Operating Hours & Location) */}
          <div className="inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3.5 sm:px-4 py-1.5 rounded-full bg-white/20 hover:bg-white/25 backdrop-blur-xl border border-white/35 text-[11px] sm:text-xs font-semibold text-white shadow-sm transition hover:scale-105 max-w-[94vw] text-center leading-snug">
            <span>
              Open Daily At {formatHourShort(poolPricing.openHour)} To {formatHourShort(poolPricing.closeHour)}
            </span>

          </div>

          {/* Main Headline with Custom Fluid/Liquid Font (ALL-CAPS) */}
          <h1 className="w-full max-w-4xl px-2 mx-auto flex flex-col items-center justify-center">
            <span className="sr-only">M.A.K INDOOR POOL</span>
            <img
              src="/images/hero-mak-indoor-pool.png"
              alt="M.A.K INDOOR POOL"
              width={640}
              height={96}
              decoding="async"
              fetchPriority="high"
              className="h-9 sm:h-12 md:h-14 lg:h-16 w-auto max-w-[92vw] object-contain drop-shadow-[0_4px_24px_rgba(0,0,0,0.85)] select-none pointer-events-none"
            />
          </h1>

          {/* Subtitle (Manrope Regular 400) */}
          <p className="font-manrope font-normal text-xs sm:text-base lg:text-lg text-white/95 leading-relaxed max-w-xl mx-auto drop-shadow-[0_1px_6px_rgba(0,0,0,0.8)] px-3">
            A clean, private and temperature-controlled indoor pool. <br className="hidden sm:inline" />
            Designed for peaceful morning laps and exclusive evening family moments.
          </p>

          {/* Maintenance Notice Banner on Hero when active */}
          {poolPricing.maintenanceMode && (
            <div className="max-w-lg mx-auto px-4 py-2 rounded-full bg-rose-600/90 backdrop-blur-md border border-rose-300/40 text-white text-xs font-bold shadow-lg">
              Pool Under Maintenance: {poolPricing.maintenanceMessage || "Online booking temporarily paused."}
            </div>
          )}

          {/* Centered CTA Buttons (Thumb-friendly mobile column, desktop row) */}
          <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 sm:gap-3.5 pt-2 w-full max-w-xs sm:max-w-none">
            <Link
              href="/book"
              className="w-full sm:w-auto bg-white hover:bg-slate-100 active:scale-95 text-slate-950 font-black px-7 py-3 rounded-full text-xs sm:text-sm shadow-[0_4px_24px_rgba(255,255,255,0.35),inset_0_1px_1px_rgba(255,255,255,0.9)] transition flex items-center justify-center gap-2 group"
            >
              <span>Book Your Slot</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
            </Link>

            <button
              type="button"
              onClick={() => setIsPlayingVideo(true)}
              className="w-full sm:w-auto bg-white/15 hover:bg-white/25 active:scale-95 backdrop-blur-xl border border-white/30 text-white font-bold px-6 py-3 rounded-full text-xs sm:text-sm transition flex items-center justify-center gap-2 shadow-[inset_0_1px_1px_rgba(255,255,255,0.4)]"
            >
              <Play className="w-3.5 h-3.5 fill-white" />
              <span>Watch Tour</span>
            </button>
          </div>

          {/* Subtle Feature Badges Row */}
          <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-6 pt-2 sm:pt-3 text-[11px] sm:text-xs font-semibold text-white/90 drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)] px-2">
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
              <span>Clean &amp; Safe</span>
            </div>
            <span className="text-white/30 hidden sm:inline">•</span>
            <div className="flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
              <span>Family Friendly</span>
            </div>
            <span className="text-white/30 hidden sm:inline">•</span>
            <div className="flex items-center gap-1.5">
              <Droplets className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
              <span>Well Maintained</span>
            </div>
            <span className="text-white/30 hidden sm:inline">•</span>
            <div className="flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
              <span>Flexible Booking</span>
            </div>
          </div>
        </div>

        {/* Bottom Floating "SCROLL ↓" Pill (Exact Haven Match) */}
        <div className="relative z-10 pt-4">
          <a
            href="#about"
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-xl border border-white/25 text-[11px] font-bold text-white/90 tracking-widest uppercase shadow-sm transition hover:scale-105 active:scale-95"
          >
            <span>SCROLL</span>
            <ArrowDown className="w-3 h-3 animate-bounce" />
          </a>
        </div>
      </section>

      {/* =========================================================================
          2. 4 QUICK-ACTION CARDS (Overlapping Below Hero)
         ========================================================================= */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 -mt-8 sm:-mt-12 relative z-20">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {/* Card 1: Book Your Slot */}
          <Link
            href="/book"
            className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-5 border border-white shadow-[0_4px_20px_rgba(20,60,110,0.06)] hover:shadow-lg hover:-translate-y-0.5 transition-all group flex items-center gap-3.5 sm:gap-4"
          >
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-sky-50 text-[#1D68BD] flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
              <Calendar className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm text-slate-900 group-hover:text-[#1D68BD] transition-colors flex items-center gap-1">
                <span>Book Your Slot</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1 font-medium">
                <span>Check availability and book instantly</span>
                <ArrowRight className="w-3 h-3 shrink-0 group-hover:translate-x-0.5 transition-transform" />
              </p>
            </div>
          </Link>

          {/* Card 2: Our Pricing */}
          <a
            href="#pricing"
            className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-5 border border-white shadow-[0_4px_20px_rgba(20,60,110,0.06)] hover:shadow-lg hover:-translate-y-0.5 transition-all group flex items-center gap-3.5 sm:gap-4"
          >
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-sky-50 text-[#0284C7] flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
              <Layers className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm text-slate-900 group-hover:text-[#0284C7] transition-colors flex items-center gap-1">
                <span>Our Pricing</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1 font-medium">
                <span>Simple and transparent rates</span>
                <ArrowRight className="w-3 h-3 shrink-0 group-hover:translate-x-0.5 transition-transform" />
              </p>
            </div>
          </a>

          {/* Card 3: View Gallery */}
          <a
            href="#gallery"
            className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-5 border border-white shadow-[0_4px_20px_rgba(20,60,110,0.06)] hover:shadow-lg hover:-translate-y-0.5 transition-all group flex items-center gap-3.5 sm:gap-4"
          >
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-sky-50 text-[#0284C7] flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
              <ImageIcon className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm text-slate-900 group-hover:text-[#0284C7] transition-colors flex items-center gap-1">
                <span>View Gallery</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1 font-medium">
                <span>Explore our pool and facilities</span>
                <ArrowRight className="w-3 h-3 shrink-0 group-hover:translate-x-0.5 transition-transform" />
              </p>
            </div>
          </a>

          {/* Card 4: Safety & Policies */}
          <a
            href="#policies"
            className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-5 border border-white shadow-[0_4px_20px_rgba(20,60,110,0.06)] hover:shadow-lg hover:-translate-y-0.5 transition-all group flex items-center gap-3.5 sm:gap-4"
          >
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-sky-50 text-[#0284C7] flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
              <ShieldCheck className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm text-slate-900 group-hover:text-[#0284C7] transition-colors flex items-center gap-1">
                <span>Safety &amp; Policies</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1 font-medium">
                <span>Booking, cancellation and safety rules</span>
                <ArrowRight className="w-3 h-3 shrink-0 group-hover:translate-x-0.5 transition-transform" />
              </p>
            </div>
          </a>
        </div>
      </section>

      {/* =========================================================================
          3. ABOUT SECTION (#about) - Exact Match to Reference Mockup
         ========================================================================= */}
      <section id="about" className="scroll-mt-24 relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 overflow-hidden">
        {/* Ambient Decorative Wave Gradient on Right Edge */}
        <div className="absolute right-0 top-1/2 -translate-y-1/2 w-[500px] h-[400px] bg-gradient-to-l from-sky-200/40 via-sky-100/20 to-transparent rounded-full blur-3xl pointer-events-none -z-0" />

        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left Column: Continuous Auto-Playing Facility Video */}
          <div className="lg:col-span-6 relative">
            <div className="relative rounded-3xl overflow-hidden shadow-md border border-white aspect-[16/10] bg-slate-950">
              {getYouTubeEmbedUrl(siteMedia.aboutVideoUrl, { mutedLoop: true }) ? (
                <iframe
                  src={getYouTubeEmbedUrl(siteMedia.aboutVideoUrl, { mutedLoop: true })!}
                  title="M.A.K Indoor Pool Tour Video"
                  allow="autoplay; encrypted-media; picture-in-picture"
                  allowFullScreen
                  className="w-full h-full border-0"
                />
              ) : (
                <video
                  key={siteMedia.aboutVideoUrl}
                  src={siteMedia.aboutVideoUrl}
                  poster={siteMedia.aboutThumbnailUrl}
                  autoPlay
                  muted
                  loop
                  playsInline
                  preload="none"
                  controls
                  className="w-full h-full object-cover"
                />
              )}
            </div>
          </div>

          {/* Right Column: About Text & Highlights */}
          <div className="lg:col-span-6 space-y-4">
            <span className="text-xs font-bold uppercase tracking-wider text-[#0284C7] block">
              About M.A.K Indoor Pool
            </span>

            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight leading-tight">
              A Modern Indoor Pool <br />
              for Everyone
            </h2>

            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed font-normal">
              M.A.K Indoor Pool offers a clean, safe and comfortable swimming environment for individuals, friends and families. Every session includes full access to both our full-length Main Pool and our dedicated shallow Kids Pool.
            </p>

            <div className="space-y-2.5 pt-1 text-xs font-semibold text-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-full bg-sky-100 text-[#0284C7] flex items-center justify-center shrink-0 shadow-sm">
                  <Waves className="w-3.5 h-3.5" />
                </div>
                <span>Main Pool &amp; Shallow Kids Pool (Both Included)</span>
              </div>
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-full bg-sky-100 text-[#0284C7] flex items-center justify-center shrink-0 shadow-sm">
                  <Clock className="w-3.5 h-3.5" />
                </div>
                <span>Public Swimming ({publicHoursLabel})</span>
              </div>
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-full bg-sky-100 text-[#0284C7] flex items-center justify-center shrink-0 shadow-sm">
                  <Users2 className="w-3.5 h-3.5" />
                </div>
                <span>Exclusive Family Bookings ({fullHoursLabel} · Full Day)</span>
              </div>
            </div>

            <div className="pt-2">
              <a
                href="#policies"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs transition active:scale-95 shadow-sm"
              >
                <span>Learn More</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>

        {/* 4 Core Principles Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-8 pt-4">
          <div className="bg-white border border-slate-100 rounded-3xl p-5 shadow-sm space-y-2.5">
            <div className="w-9 h-9 rounded-2xl bg-sky-50 text-[#0284C7] border border-sky-100/60 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-xs sm:text-sm text-slate-900">Hospital-Grade Hygiene</h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Dual sand filtration running 24/7 with strict twice-daily chlorine (1.5–3.0 ppm) and pH testing.
            </p>
          </div>

          <div className="bg-white border border-slate-100 rounded-3xl p-5 shadow-sm space-y-2.5">
            <div className="w-9 h-9 rounded-2xl bg-sky-50 text-[#0284C7] border border-sky-100/60 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-xs sm:text-sm text-slate-900">100% Family Privacy</h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              During exclusive family slots ({fullDayShortLabel} full day &amp; evening), the pool is entirely locked for your group with zero outside visitors.
            </p>
          </div>

          <div className="bg-white border border-slate-100 rounded-3xl p-5 shadow-sm space-y-2.5">
            <div className="w-9 h-9 rounded-2xl bg-sky-50 text-[#0284C7] border border-sky-100/60 flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-xs sm:text-sm text-slate-900">Strict Capacity Limits</h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              We cap public slots strictly to {poolCapacity} swimmers to avoid overcrowding and ensure a calm experience.
            </p>
          </div>

          <div className="bg-white border border-slate-100 rounded-3xl p-5 shadow-sm space-y-2.5">
            <div className="w-9 h-9 rounded-2xl bg-sky-50 text-[#0284C7] border border-sky-100/60 flex items-center justify-center shrink-0">
              <Droplets className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-xs sm:text-sm text-slate-900">All-Weather Comfort</h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Fully enclosed indoor architecture prevents sunburns, tropical rain interference, and external debris.
            </p>
          </div>
        </div>
      </section>

      {/* =========================================================================
          4. STATS RIBBON (Soft Light Blue Rounded Container - Exact Mockup Match)
         ========================================================================= */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-[#E4F2FE] rounded-3xl p-4 sm:p-6 border border-sky-200/50 shadow-sm">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 md:gap-0 md:divide-x divide-sky-200/70 text-xs text-slate-700">
            {/* Stat 1 */}
            <div className="flex items-center gap-2.5 sm:gap-3 px-1 sm:px-4 justify-start md:justify-center">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-2xl bg-white text-[#0284C7] flex items-center justify-center shrink-0 shadow-sm">
                <Waves className="w-4 h-4 sm:w-5 sm:h-5 text-[#0284C7]" />
              </div>
              <div className="min-w-0">
                <span className="font-bold text-base text-slate-900 block leading-tight tabular-nums">2</span>
                <span className="text-slate-600 font-medium block text-[11px] leading-tight">Swimming Modes</span>
              </div>
            </div>

            {/* Stat 2 */}
            <div className="flex items-center gap-2.5 sm:gap-3 px-1 sm:px-4 justify-start md:justify-center">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-2xl bg-white text-[#0284C7] flex items-center justify-center shrink-0 shadow-sm">
                <Calendar className="w-4 h-4 sm:w-5 sm:h-5 text-[#0284C7]" />
              </div>
              <div className="min-w-0">
                <span className="font-bold text-base text-slate-900 block leading-tight tabular-nums">12+</span>
                <span className="text-slate-600 font-medium block text-[11px] leading-tight">Hours Daily</span>
              </div>
            </div>

            {/* Stat 3 */}
            <div className="flex items-center gap-2.5 sm:gap-3 px-1 sm:px-4 justify-start md:justify-center">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-2xl bg-white text-[#0284C7] flex items-center justify-center shrink-0 shadow-sm">
                <Users2 className="w-4 h-4 sm:w-5 sm:h-5 text-[#0284C7]" />
              </div>
              <div className="min-w-0">
                <span className="font-semibold text-sm text-slate-900 block leading-tight">Family Friendly</span>
                <span className="text-slate-600 font-medium block text-[11px] leading-tight">Exclusive Bookings</span>
              </div>
            </div>

            {/* Stat 4 */}
            <div className="flex items-center gap-2.5 sm:gap-3 px-1 sm:px-4 justify-start md:justify-center">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-2xl bg-white text-[#0284C7] flex items-center justify-center shrink-0 shadow-sm">
                <ShieldCheck className="w-4 h-4 sm:w-5 sm:h-5 text-[#0284C7]" />
              </div>
              <div className="min-w-0">
                <span className="font-semibold text-sm text-slate-900 block leading-tight">Safe &amp; Hygienic</span>
                <span className="text-slate-600 font-medium block text-[11px] leading-tight">Clean &amp; Well Maintained</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          OUR POOLS SECTION - Main Pool & Dedicated Kids Pool (Included Facility)
         ========================================================================= */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-3">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-[#0284C7] block">
              Facility Highlights
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight mt-1">
              Our Pools
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 font-normal mt-0.5">
              Access to both our Main Pool and shallow Kids Pool is included with every session.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-bold border border-emerald-200/80">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            <span>Both Pools Included</span>
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6 items-stretch">
          {/* Pool Card 1: Main Pool */}
          <div className="bg-white rounded-3xl p-4 sm:p-6 lg:p-7 border border-slate-200/80 shadow-sm space-y-4 flex flex-col justify-between">
            <div className="space-y-3.5">
              <div className="relative aspect-[16/10] rounded-2xl overflow-hidden shadow-sm">
                <img
                  src={siteMedia.mainPoolPhotoUrl}
                  alt="M.A.K Main Indoor Pool"
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover"
                />
                <div className="absolute top-3 left-3 px-3 py-1 rounded-full bg-slate-950/80 backdrop-blur-md text-white text-[11px] font-bold">
                  Main Pool
                </div>
                <div className="absolute bottom-3 right-3 px-3 py-1 rounded-full bg-white/95 backdrop-blur-md text-slate-900 text-[11px] font-semibold shadow-sm">
                  Depth: 2.5 ft – 5 ft
                </div>
              </div>

              <div>
                <h3 className="text-lg font-bold text-slate-900 tracking-tight">
                  Full-Length Main Pool
                </h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Spacious indoor pool with a gradual slope depth designed for lap swimming, casual recreational dips, and exclusive family sessions.
                </p>
              </div>

              <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 xl:grid-cols-2 gap-2.5 text-xs text-slate-700">
                <div className="flex items-center gap-2">
                  <Waves className="w-4 h-4 text-[#0284C7] shrink-0" />
                  <span>Gradual 2.5 ft to 5 ft depth</span>
                </div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#0284C7] shrink-0" />
                  <span>Continuous 24/7 sand filtration</span>
                </div>
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#0284C7] shrink-0" />
                  <span>Open for public &amp; family sessions</span>
                </div>
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#0284C7] shrink-0" />
                  <span>Strict {poolCapacity} swimmer capacity cap</span>
                </div>
              </div>
            </div>
          </div>

          {/* Pool Card 2: Kids Pool */}
          <div className="bg-white rounded-3xl p-4 sm:p-6 lg:p-7 border border-slate-200/80 shadow-sm space-y-4 flex flex-col justify-between">
            <div className="space-y-3.5">
              <div className="relative aspect-[16/10] rounded-2xl overflow-hidden shadow-sm">
                <img
                  src={siteMedia.kidsPoolPhotoUrl}
                  alt="M.A.K Dedicated Kids Pool"
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover"
                />
                <div className="absolute top-3 left-3 px-3 py-1 rounded-full bg-sky-600 text-white text-[11px] font-bold">
                  Kids Pool
                </div>
                <div className="absolute bottom-3 right-3 px-3 py-1 rounded-full bg-white/95 backdrop-blur-md text-emerald-700 text-[11px] font-semibold shadow-sm">
                  Included with Entry
                </div>
              </div>

              <div>
                <h3 className="text-lg font-bold text-slate-900 tracking-tight">
                  Dedicated Shallow Kids Pool
                </h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  A safe, shallow wading and splash pool built within the facility for toddlers and young children to enjoy water in complete safety under adult supervision.
                </p>
              </div>

              <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 xl:grid-cols-2 gap-2.5 text-xs text-slate-700">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#0284C7] shrink-0" />
                  <span>Safe shallow depth for young kids</span>
                </div>
                <div className="flex items-center gap-2">
                  <LifeBuoy className="w-4 h-4 text-[#0284C7] shrink-0" />
                  <span>Complimentary flotation gear</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>100% Included at no extra fee</span>
                </div>
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#0284C7] shrink-0" />
                  <span>Adult supervision required</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          5. "OUR PRICING" SECTION (#pricing) - Exact Match to Mockup + Interactive Estimator
         ========================================================================= */}
      <section id="pricing" className="scroll-mt-24 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            Our Pricing
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 font-normal mt-0.5">
            Simple and transparent pricing for all your swimming needs.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6 items-stretch">
          {/* Pricing Card 1: Public Swimming */}
          <Link
            href="/book?type=PUBLIC"
            className="relative overflow-hidden bg-gradient-to-br from-[#EBF5FF] via-[#E1F0FE] to-[#D5EAFF] border border-sky-200 hover:border-sky-300 rounded-3xl p-5 sm:p-7 lg:p-8 shadow-sm hover:shadow-md transition-all group block space-y-4"
          >
            <div className="relative z-10 space-y-4">
              <div className="flex items-center gap-2.5 text-slate-900 font-bold text-sm">
                <div className="w-8 h-8 rounded-xl bg-white text-[#0284C7] flex items-center justify-center shrink-0 shadow-sm group-hover:scale-105 transition-transform">
                  <Waves className="w-4 h-4" />
                </div>
                <span className="text-base font-semibold">Public Swimming</span>
              </div>

              <div>
                <div className="flex items-baseline gap-1.5">
                  {configLoaded ? (
                    <>
                      <span className="text-3xl sm:text-4xl font-bold text-slate-900 tracking-tight tabular-nums">
                        ₹{poolPricing.publicRate.toLocaleString("en-IN")}
                      </span>
                      <span className="text-sm font-semibold text-slate-500">/ hour</span>
                    </>
                  ) : configFailed ? (
                    <span className="text-sm font-semibold text-rose-700">Rate unavailable</span>
                  ) : (
                    <span className="inline-block h-9 w-24 rounded-lg bg-sky-200/60 animate-pulse" />
                  )}
                </div>
                <div className="text-xs text-slate-500 font-medium mt-0.5">per person</div>
              </div>

              <div className="space-y-2.5 text-xs text-slate-700 font-medium pt-2 border-t border-sky-200/60">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>Pool access ({publicHoursLabel})</span>
                </div>
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>Kids Pool access included</span>
                </div>
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>Ideal for individuals and groups (max {poolCapacity} swimmers)</span>
                </div>
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>Clean and supervised environment</span>
                </div>
              </div>
            </div>

            {/* Decorative Ambient Waves */}
            <svg
              className="absolute -bottom-2 -right-2 w-72 h-36 opacity-30 pointer-events-none"
              viewBox="0 0 200 100"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M0 60 C50 35 100 80 150 45 C180 25 200 55 220 45 L220 100 L0 100 Z"
                fill="#0284C7"
              />
            </svg>
          </Link>

          {/* Pricing Card 2: Exclusive Family Booking */}
          <Link
            href="/book?type=FAMILY"
            className="relative overflow-hidden bg-gradient-to-br from-[#FAF5FF] via-[#F6EDFD] to-[#EEDEFB] border border-purple-200 hover:border-purple-300 rounded-3xl p-5 sm:p-7 lg:p-8 shadow-sm hover:shadow-md transition-all group block space-y-4"
          >
            <div className="relative z-10 space-y-4">
              <div className="flex items-center gap-2.5 text-slate-900 font-bold text-sm">
                <div className="w-8 h-8 rounded-xl bg-white text-[#9333EA] flex items-center justify-center shrink-0 shadow-sm group-hover:scale-105 transition-transform">
                  <Users2 className="w-4 h-4" />
                </div>
                <span className="text-base font-semibold">Exclusive Family Booking</span>
              </div>

              <div>
                <div className="flex items-baseline gap-1.5">
                  {configLoaded ? (
                    <>
                      <span className="text-3xl sm:text-4xl font-bold text-slate-900 tracking-tight tabular-nums">
                        ₹{poolPricing.familyBaseRate.toLocaleString("en-IN")}
                      </span>
                      <span className="text-sm font-semibold text-slate-500">/ hour</span>
                    </>
                  ) : configFailed ? (
                    <span className="text-sm font-semibold text-rose-700">Rate unavailable</span>
                  ) : (
                    <span className="inline-block h-9 w-28 rounded-lg bg-purple-200/60 animate-pulse" />
                  )}
                </div>
                <div className="text-xs text-slate-500 font-medium mt-0.5">
                  up to {poolPricing.familyBaseGuests} people
                </div>
              </div>

              <div className="space-y-2.5 text-xs text-slate-700 font-medium pt-2 border-t border-purple-200/60">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>Private pool access ({fullHoursLabel} full day &amp; evening)</span>
                </div>
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>Kids Pool access included</span>
                </div>
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    ₹{poolPricing.familyExtraRate} per additional person / hour (above{" "}
                    {poolPricing.familyBaseGuests} people)
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    ₹{poolPricing.familyAdvanceAmount.toLocaleString("en-IN")} advance required per booking
                  </span>
                </div>
              </div>
            </div>

            {/* Decorative Ambient Waves */}
            <svg
              className="absolute -bottom-2 -right-2 w-72 h-36 opacity-25 pointer-events-none"
              viewBox="0 0 200 100"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M0 60 C50 35 100 80 150 45 C180 25 200 55 220 45 L220 100 L0 100 Z"
                fill="#9333EA"
              />
            </svg>
          </Link>
        </div>

        {/* Interactive Live Price Estimator (Public & Exclusive Family) */}
        <div className="bg-white rounded-3xl p-4 sm:p-6 lg:p-8 border border-slate-100 shadow-[0_4px_20px_rgba(20,60,110,0.05)] mt-4 space-y-5 sm:space-y-6">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-2xl bg-sky-50 text-[#0284C7] flex items-center justify-center shrink-0">
                <Calculator className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-semibold text-base text-slate-900">
                  Instant Price Estimator
                </h3>
                <p className="text-xs text-slate-500 font-normal">
                  Switch between Public Swimming &amp; Exclusive Family sessions to calculate exact pricing.
                </p>
              </div>
            </div>

            {/* Public vs Family Toggle Switch */}
            <div className="flex sm:inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200/70 text-xs font-bold w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setCalcType("PUBLIC")}
                className={`flex-1 sm:flex-initial px-2.5 sm:px-3.5 py-2 sm:py-1.5 rounded-lg whitespace-nowrap transition ${
                  calcType === "PUBLIC"
                    ? "bg-[#0284C7] text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Public Swimming
              </button>
              <button
                type="button"
                onClick={() => setCalcType("FAMILY")}
                className={`flex-1 sm:flex-initial px-2.5 sm:px-3.5 py-2 sm:py-1.5 rounded-lg whitespace-nowrap transition ${
                  calcType === "FAMILY"
                    ? "bg-[#9333EA] text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Exclusive Family
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6 items-center">
            {/* Sliders & Controls */}
            <div className="space-y-5">
              <div>
                <div className="flex justify-between items-center text-xs font-bold text-slate-800 mb-2">
                  <span>Number of Swimmers:</span>
                  <span
                    className={`font-bold text-sm tabular-nums ${
                      isFamilyMode ? "text-[#9333EA]" : "text-[#0284C7]"
                    }`}
                  >
                    {calcGuests} {calcGuests === 1 ? "Person" : "People"}
                  </span>
                </div>
                <input
                  type="range"
                  min="1"
                  max={poolCapacity}
                  value={calcGuests}
                  onChange={(e) => setCalcGuests(parseInt(e.target.value))}
                  className={`w-full cursor-pointer ${
                    isFamilyMode ? "accent-[#9333EA]" : "accent-[#0284C7]"
                  }`}
                />
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] text-slate-500 font-medium mt-1.5">
                  <span>1 guest</span>
                  <span className="text-center">
                    {isFamilyMode
                      ? `${poolPricing.familyBaseGuests} (Included base)`
                      : `Shared (${publicHoursLabel})`}
                  </span>
                  <span>{poolCapacity} max</span>
                </div>
              </div>

              <div>
                <div className="flex justify-between items-center text-xs font-bold text-slate-800 mb-2">
                  <span>Duration of Session:</span>
                  <span
                    className={`font-bold text-sm tabular-nums ${
                      isFamilyMode ? "text-[#9333EA]" : "text-[#0284C7]"
                    }`}
                  >
                    {calcHours} {calcHours === 1 ? "Hour" : "Hours"}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {[1, 2, 3, 4].map((hrs) => (
                    <button
                      key={hrs}
                      type="button"
                      onClick={() => setCalcHours(hrs)}
                      className={`py-2 text-xs font-semibold rounded-xl border transition-all ${
                        calcHours === hrs
                          ? isFamilyMode
                            ? "bg-[#9333EA] text-white border-[#9333EA] shadow-sm"
                            : "bg-[#0284C7] text-white border-[#0284C7] shadow-sm"
                          : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      {hrs} hr{hrs > 1 ? "s" : ""}
                    </button>
                  ))}
                </div>
              </div>

              {!isFamilyMode && publicTotalPrice >= familyTotalPrice && (
                <div className="p-3 rounded-xl bg-purple-50 border border-purple-200/80 text-[11px] text-purple-900 font-medium flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
                  <span>
                    Tip: For {calcGuests} guests ({calcHours}h), an Exclusive Private Family slot is{" "}
                    <strong>₹{familyTotalPrice.toLocaleString("en-IN")}</strong>!
                  </span>
                  <button
                    type="button"
                    onClick={() => setCalcType("FAMILY")}
                    className="px-2.5 py-1 rounded-lg bg-[#9333EA] text-white font-bold text-[10px] shrink-0"
                  >
                    Switch
                  </button>
                </div>
              )}
            </div>

            {/* Price Breakdown Summary */}
            <div className="bg-[#F8FAFC] border border-slate-200/80 rounded-2xl p-4 sm:p-5 space-y-3 text-xs">
              {isFamilyMode ? (
                <>
                  <div className="flex justify-between gap-3 text-slate-600">
                    <span>
                      Base Rate ({calcHours} {calcHours === 1 ? "hr" : "hrs"} × ₹{poolPricing.familyBaseRate.toLocaleString("en-IN")}):
                    </span>
                    <span className="font-semibold text-slate-800 tabular-nums shrink-0">
                      ₹{familyBaseTotal.toLocaleString("en-IN")}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 text-slate-600">
                    <span>
                      Extra Guests ({extraGuests} extra × ₹{poolPricing.familyExtraRate}/hr × {calcHours} {calcHours === 1 ? "hr" : "hrs"}):
                    </span>
                    <span className="font-semibold text-slate-800 tabular-nums shrink-0">
                      ₹{extraPrice.toLocaleString("en-IN")}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex justify-between gap-3 text-slate-600">
                    <span>
                      Public Rate ({calcGuests} × ₹{poolPricing.publicRate}/hr × {calcHours} {calcHours === 1 ? "hr" : "hrs"}):
                    </span>
                    <span className="font-semibold text-slate-800 tabular-nums shrink-0">
                      ₹{publicTotalPrice.toLocaleString("en-IN")}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 text-slate-600">
                    <span>Session Hours:</span>
                    <span className="font-semibold text-slate-800 text-right shrink-0">{publicHoursLabel}</span>
                  </div>
                </>
              )}

              <div className="flex justify-between gap-3 text-slate-900 font-bold text-sm pt-2 border-t border-slate-200">
                <span>Estimated Total:</span>
                <span
                  className={`text-base font-bold tabular-nums shrink-0 ${
                    isFamilyMode ? "text-[#9333EA]" : "text-[#0284C7]"
                  }`}
                >
                  ₹{totalPrice.toLocaleString("en-IN")}
                </span>
              </div>
              <div className="flex justify-between gap-3 text-emerald-700 font-medium pt-1">
                <span>{isFamilyMode ? "Advance Required Online:" : "Full Payment Online:"}</span>
                <span className="font-bold tabular-nums shrink-0">₹{advanceRequired.toLocaleString("en-IN")}</span>
              </div>
              <div className="flex justify-between gap-3 text-slate-500 font-medium">
                <span>Balance at Check-in:</span>
                <span className="font-semibold text-slate-700 tabular-nums shrink-0">
                  ₹{balanceAtCounter.toLocaleString("en-IN")}
                </span>
              </div>

              <div className="pt-2">
                <Link
                  href={`/book?type=${calcType}&guests=${calcGuests}&hours=${calcHours}`}
                  className={`w-full text-white py-2.5 rounded-xl font-bold text-xs text-center flex items-center justify-center gap-2 shadow-sm transition ${
                    isFamilyMode
                      ? "bg-[#9333EA] hover:bg-[#7E22CE]"
                      : "bg-[#0284C7] hover:bg-[#0369a1]"
                  }`}
                >
                  <span>
                    Book {isFamilyMode ? "Family" : "Public"} With This Estimate
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          6. "EXPLORE OUR POOL" SECTION (#gallery) - Interactive Showcase & Tabs
         ========================================================================= */}
      <section id="gallery" className="scroll-mt-24 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              Explore Our Pool
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 font-normal mt-0.5">
              Take a look at our indoor pool, facilities and ambiance.
            </p>
          </div>

          {/* Category Filter Pills */}
          <div className="flex flex-wrap items-center justify-start sm:justify-center gap-1.5 bg-white p-1.5 rounded-2xl sm:rounded-full border border-slate-200 shadow-sm w-full sm:w-auto">
            {[
              { id: "ALL", label: "All Facilities" },
              { id: "POOL", label: "Main Pool" },
              { id: "KIDS", label: "Kids Pool" },
              { id: "LOUNGE", label: "Lounge" },
              { id: "FACILITIES", label: "Amenities" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveGalleryTab(tab.id)}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition ${activeGalleryTab === tab.id
                  ? "bg-[#0284C7] text-white font-bold shadow-sm"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                  }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* 6 Photo Cards Grid (with loading skeletons until /api/gallery settles) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {galleryLoading
            ? Array.from({ length: 6 }, (_, idx) => (
                <div
                  key={`gal-skel-${idx}`}
                  className="bg-white rounded-3xl overflow-hidden shadow-sm border border-white flex flex-col animate-pulse"
                >
                  <div className="aspect-[16/10] bg-slate-200/80" />
                  <div className="p-4 space-y-2">
                    <div className="h-4 w-2/3 bg-slate-200 rounded" />
                    <div className="h-3 w-full bg-slate-100 rounded" />
                  </div>
                </div>
              ))
            : filteredGallery.map((photo, index) => (
            <div
              key={photo.id || photo.title || index}
              onClick={() => setLightboxIndex(index)}
              className="group bg-white rounded-3xl overflow-hidden shadow-sm border border-white hover:shadow-md transition-all cursor-pointer flex flex-col"
            >
              <div className="relative aspect-[16/10] overflow-hidden">
                <img
                  src={photo.src}
                  alt={photo.title}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-slate-900/10 group-hover:bg-transparent transition-colors" />
                <span className="absolute top-3 left-3 px-2.5 py-0.5 rounded-full bg-white/90 backdrop-blur-sm text-[11px] font-bold text-slate-800 shadow-sm">
                  {photo.categoryLabel}
                </span>
              </div>
              <div className="p-4 space-y-1">
                <h4 className="font-bold text-xs sm:text-sm text-slate-900 group-hover:text-[#0284C7] transition-colors">
                  {photo.title}
                </h4>
                <p className="text-[11px] text-slate-500 line-clamp-2 leading-relaxed">
                  {photo.desc}
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* =========================================================================
          7. "SAFETY & POLICIES" SECTION (#policies)
         ========================================================================= */}
      <section id="policies" className="scroll-mt-24 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            Safety &amp; Policies
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 font-normal mt-0.5">
            Clear rules regarding reservations, rescheduling, hygiene, and guest safety.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {/* Policy 1: Rescheduling */}
          <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-sm space-y-3">
            <div className="w-10 h-10 rounded-2xl bg-sky-50 text-[#0284C7] border border-sky-100/60 flex items-center justify-center shrink-0">
              <RefreshCw className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-sm text-slate-900">Rescheduling Policy</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Customers may reschedule their booking online free of charge{" "}
              {poolPricing.rescheduleCutoffHours === 0 ? (
                <strong>anytime before</strong>
              ) : (
                <>
                  up to{" "}
                  <strong>
                    {poolPricing.rescheduleCutoffHours} hour
                    {poolPricing.rescheduleCutoffHours === 1 ? "" : "s"} before
                  </strong>
                </>
              )}{" "}
              confirmed slot time, subject to availability.
            </p>
          </div>

          {/* Policy 2: Cancellations */}
          <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-sm space-y-3">
            <div className="w-10 h-10 rounded-2xl bg-sky-50 text-[#0284C7] border border-sky-100/60 flex items-center justify-center shrink-0">
              <XCircle className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-sm text-slate-900">Cancellation &amp; Refund</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Full advance deposit refunded for cancellations{" "}
              {poolPricing.cancellationCutoffHours === 0 ? (
                <strong>anytime prior</strong>
              ) : (
                <>
                  at least{" "}
                  <strong>
                    {poolPricing.cancellationCutoffHours} hour
                    {poolPricing.cancellationCutoffHours === 1 ? "" : "s"} prior
                  </strong>
                </>
              )}{" "}
              to start time. Late cancellations forfeit deposit.
            </p>
          </div>

          {/* Policy 3: Hygiene & Attire */}
          <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-sm space-y-3">
            <div className="w-10 h-10 rounded-2xl bg-sky-50 text-[#0284C7] border border-sky-100/60 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-sm text-slate-900">Hygiene &amp; Attire</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Synthetic/nylon swimwear is strictly mandatory. Cotton clothing, underwear, and oily hair products are forbidden in the pool.
            </p>
          </div>

          {/* Policy 4: Child Safety */}
          <div className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-sm space-y-3">
            <div className="w-10 h-10 rounded-2xl bg-sky-50 text-[#0284C7] border border-sky-100/60 flex items-center justify-center shrink-0">
              <LifeBuoy className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-sm text-slate-900">Child Safety</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Gradual slope from 2.5 ft shallow zone up to 5 ft depth. Free flotation gear provided. Children below 12 must be supervised.
            </p>
          </div>
        </div>
      </section>

      {/* =========================================================================
          8. "FREQUENTLY ASKED QUESTIONS" (#faq)
         ========================================================================= */}
      <section id="faq" className="scroll-mt-24 max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="text-center space-y-2">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            Frequently Asked Questions
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 font-normal">
            Everything you need to know about visiting, payments, safety, and booking.
          </p>

          {/* FAQ Category Filters */}
          <div className="flex flex-wrap items-center justify-center gap-1.5 pt-3">
            {FAQ_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setFaqCategory(cat.id);
                  setOpenFaqIndex(0);
                }}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition ${faqCategory === cat.id
                  ? "bg-[#0284C7] text-white font-bold shadow-sm"
                  : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
                  }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {/* Accordions */}
        <div className="space-y-3 pt-2">
          {filteredFaqs.map((faq, index) => {
            const isOpen = openFaqIndex === index;
            return (
              <div
                key={faq.id}
                className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-sm transition-all"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaqIndex(isOpen ? null : index)}
                  className="w-full text-left px-5 py-4 flex items-center justify-between gap-4 font-bold text-xs sm:text-sm text-slate-900 hover:text-[#0284C7] transition-colors"
                >
                  <span>{faq.question}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${isOpen ? "rotate-180 text-[#0284C7]" : ""
                      }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-5 pb-4 text-xs text-slate-600 leading-relaxed border-t border-slate-100 pt-3 whitespace-pre-line">
                    {faq.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* =========================================================================
          9. "CONTACT US" SECTION (#contact) - Info Cards + Message Form
         ========================================================================= */}
      <section id="contact" className="scroll-mt-24 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            Contact Us
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 font-normal mt-0.5">
            Have questions about private family bookings, timings, or location? We are always here to assist you.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-8 items-start">
          {/* Left Column: Contact Details Cards */}
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-white rounded-3xl p-4 sm:p-6 lg:p-8 border border-white shadow-[0_4px_20px_rgba(20,60,110,0.05)] space-y-5">
              <h3 className="text-base font-semibold text-slate-900">
                Facility &amp; Desk Information
              </h3>

              <div className="space-y-4 text-xs text-slate-700">
                <div className="flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-2xl bg-sky-50 text-[#0284C7] flex items-center justify-center shrink-0">
                    <MapPin className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <strong className="block text-slate-900 text-xs sm:text-sm">Pool Address</strong>
                    <span className="text-slate-600 leading-relaxed block mt-0.5">
                      {poolPricing.address}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500 block mt-0.5">
                      Landmark: Near MAK Auditorium &bull; PIN: 676311
                    </span>
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${poolPricing.poolName} MAK Auditorium Moonniyur Kerala 676311`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block text-[#0284C7] hover:underline font-bold mt-1.5 text-[11px]"
                    >
                      Open Pin in Google Maps &rarr;
                    </a>
                  </div>
                </div>

                <div className="flex items-start gap-3.5 pt-3 border-t border-slate-100">
                  <div className="w-9 h-9 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                    <Phone className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <strong className="block text-slate-900 text-xs sm:text-sm">Phone Support</strong>
                    <a
                      href={toTelHref(poolPricing.contactPhone)}
                      className="text-[#0284C7] hover:underline font-bold tabular-nums block mt-0.5"
                    >
                      {poolPricing.contactPhone}
                    </a>
                    <span className="text-slate-400 text-[11px]">Direct line for questions and instant support</span>
                  </div>
                </div>

                {poolPricing.contactEmail && (
                  <div className="flex items-start gap-3.5 pt-3 border-t border-slate-100">
                    <div className="w-9 h-9 rounded-2xl bg-sky-50 text-[#0284C7] flex items-center justify-center shrink-0">
                      <Mail className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <strong className="block text-slate-900 text-xs sm:text-sm">Email Desk</strong>
                      <a
                        href={`mailto:${poolPricing.contactEmail}`}
                        className="text-[#0284C7] hover:underline font-bold block mt-0.5 break-all"
                      >
                        {poolPricing.contactEmail}
                      </a>
                      <span className="text-slate-400 text-[11px]">Bookings, school trips &amp; group queries</span>
                    </div>
                  </div>
                )}

                <div className="flex items-start gap-3.5 pt-3 border-t border-slate-100">
                  <div className="w-9 h-9 rounded-2xl bg-green-50 text-green-600 flex items-center justify-center shrink-0">
                    <MessageCircle className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <strong className="block text-slate-900 text-xs sm:text-sm">WhatsApp Concierge</strong>
                    <a
                      href={toWhatsAppHref(poolPricing.contactPhone)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-green-700 hover:underline font-bold block mt-0.5"
                    >
                      {poolPricing.contactPhone} (Chat Now)
                    </a>
                    <span className="text-slate-400 text-[11px]">Instant slot confirmation &amp; driving directions</span>
                  </div>
                </div>

                <div className="flex items-start gap-3.5 pt-3 border-t border-slate-100">
                  <div className="w-9 h-9 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                    <Clock className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <strong className="block text-slate-900 text-xs sm:text-sm">Desk Hours</strong>
                    <span className="text-slate-600 block mt-0.5">{fullHoursLabel} (Daily)</span>
                    <span className="text-slate-400 text-[11px]">Open 7 days a week including public holidays</span>
                  </div>
                </div>
              </div>

              {/* Embedded Google Map Pin Preview */}
              <div className="pt-2 rounded-2xl overflow-hidden border border-slate-200/80 bg-slate-100">
                <iframe
                  title="M.A.K Indoor Pool Location Map — Moonniyur, Kerala 676311"
                  src="https://www.google.com/maps?q=MAK+Indoor+Pool+MAK+Auditorium+Moonniyur+Malappuram+Kerala+676311&output=embed"
                  className="w-full h-44 border-0"
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                />
              </div>
            </div>
          </div>

          {/* Right Column: Enquiry Form */}
          <div className="lg:col-span-7">
            <div className="bg-white rounded-3xl p-4 sm:p-6 lg:p-8 border border-white shadow-[0_4px_20px_rgba(20,60,110,0.05)]">
              {contactSubmitted ? (
                <div className="text-center py-10 space-y-4">
                  <div className="w-14 h-14 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-sm">
                    <CheckCircle2 className="w-7 h-7" />
                  </div>
                  <h3 className="text-lg font-bold text-slate-900">Message Received!</h3>
                  <p className="text-xs text-slate-600 max-w-sm mx-auto leading-relaxed">
                    Thank you, <strong>{contactForm.name}</strong>. Our reception desk has logged your inquiry{contactTicket ? ` (${contactTicket})` : ""} and will contact you at <strong>{contactForm.phone}</strong> shortly.
                  </p>
                  <div className="pt-2">
                    <a
                      href={toWhatsAppHref(poolPricing.contactPhone)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm transition"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>Chat on WhatsApp Now</span>
                    </a>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleContactSubmit} className="space-y-4">
                  <h3 className="text-base font-semibold text-slate-900">
                    Send Us an Inquiry
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Your Full Name *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Enter your full name"
                        value={contactForm.name}
                        onChange={(e) =>
                          setContactForm({ ...contactForm, name: e.target.value })
                        }
                        className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-[#0284C7] outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Phone Number *
                      </label>
                      <input
                        type="tel"
                        required
                        inputMode="numeric"
                        maxLength={12}
                        placeholder="Enter 10-digit mobile number"
                        value={contactForm.phone}
                        onChange={(e) =>
                          setContactForm({ ...contactForm, phone: sanitizeIndianPhoneInput(e.target.value) })
                        }
                        className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-[#0284C7] outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Subject
                    </label>
                    <select
                      value={contactForm.subject}
                      onChange={(e) =>
                        setContactForm({ ...contactForm, subject: e.target.value })
                      }
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-[#0284C7] outline-none bg-white"
                    >
                      <option value="Family Booking">Exclusive Family Booking Inquiry</option>
                      <option value="Public Swimming">Public Swimming Question</option>
                      <option value="Group Celebration">Special Group / Birthday Event</option>
                      <option value="Other">Other Inquiry</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Message / Special Requests
                    </label>
                    <textarea
                      rows={3}
                      placeholder="Share preferred date, guest count, or any questions..."
                      value={contactForm.message}
                      onChange={(e) =>
                        setContactForm({ ...contactForm, message: e.target.value })
                      }
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-[#0284C7] outline-none resize-none"
                    />
                  </div>

                  {contactError && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                      {contactError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={contactSubmitting}
                    className="w-full bg-[#0284C7] hover:bg-[#0369a1] disabled:opacity-50 text-white py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition active:scale-95"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{contactSubmitting ? "Sending Inquiry..." : "Submit Inquiry"}</span>
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          10. "READY TO SWIM?" CTA BANNER (Exact Match)
         ========================================================================= */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-gradient-to-r from-[#0077B6] via-[#0096C7] to-[#00B4D8] rounded-3xl p-5 sm:p-8 lg:p-9 text-white shadow-xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-5">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight leading-tight">
              Ready to Swim?
            </h2>
            <p className="text-cyan-100 text-xs sm:text-sm mt-1 max-w-xl font-normal leading-relaxed">
              Book your slot now and enjoy a clean and premium indoor pool.
            </p>
          </div>

          <Link
            href="/book"
            className="w-full sm:w-auto justify-center bg-white hover:bg-slate-100 active:scale-95 text-slate-900 font-bold px-7 py-3 rounded-full text-xs sm:text-sm shadow-lg transition inline-flex items-center gap-2 shrink-0"
          >
            <span>Book Now</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </section>

      {/* =========================================================================
          LIGHTBOX MODAL FOR GALLERY
         ========================================================================= */}
      {lightboxIndex !== null && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4">
          <button
            type="button"
            onClick={() => setLightboxIndex(null)}
            className="absolute top-4 right-4 z-10 p-2 rounded-full bg-black/50 text-white hover:bg-white/30 transition"
            aria-label="Close photo preview"
          >
            <X className="w-6 h-6" />
          </button>

          {/* Navigation Previous */}
          <button
            type="button"
            onClick={() =>
              setLightboxIndex(
                (lightboxIndex - 1 + filteredGallery.length) %
                filteredGallery.length
              )
            }
            className="absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 z-10 p-2 rounded-full bg-black/50 text-white hover:bg-white/30 transition"
            aria-label="Previous photo"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>

          <div className="max-w-4xl max-h-[85vh] flex flex-col items-center px-6 sm:px-10">
            <img
              src={filteredGallery[lightboxIndex].src}
              alt={filteredGallery[lightboxIndex].title}
              decoding="async"
              className="max-h-[65vh] sm:max-h-[70vh] w-auto rounded-2xl object-contain shadow-2xl"
            />
            <div className="text-center text-white mt-4 space-y-1">
              <h3 className="font-bold text-base sm:text-lg">
                {filteredGallery[lightboxIndex].title}
              </h3>
              <p className="text-xs sm:text-sm text-slate-300 max-w-lg">
                {filteredGallery[lightboxIndex].desc}
              </p>
            </div>
          </div>

          {/* Navigation Next */}
          <button
            type="button"
            onClick={() =>
              setLightboxIndex((lightboxIndex + 1) % filteredGallery.length)
            }
            className="absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 z-10 p-2 rounded-full bg-black/50 text-white hover:bg-white/30 transition"
            aria-label="Next photo"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        </div>
      )}

      {/* =========================================================================
          VIDEO SHOWCASE MODAL
         ========================================================================= */}
      {isPlayingVideo && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="relative bg-slate-900 border border-white/20 rounded-3xl overflow-hidden max-w-3xl w-full shadow-2xl">
            <button
              type="button"
              onClick={() => setIsPlayingVideo(false)}
              className="absolute top-3.5 right-3.5 z-10 p-2 rounded-full bg-black/60 text-white hover:bg-black/80 transition"
              aria-label="Close video player"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="p-4 sm:p-6 text-white text-center space-y-3">
              <h3 className="text-lg font-bold">M.A.K Indoor Pool Facility Tour</h3>
              <p className="text-xs text-slate-300">
                Experience our pristine indoor pool, changing suites, and family environment.
              </p>
              <div className="aspect-[9/16] sm:aspect-video max-h-[70vh] rounded-2xl overflow-hidden bg-black flex items-center justify-center relative">
                {getYouTubeEmbedUrl(siteMedia.aboutVideoUrl) ? (
                  <iframe
                    src={getYouTubeEmbedUrl(siteMedia.aboutVideoUrl)!}
                    title="M.A.K Indoor Pool Facility Tour"
                    allow="autoplay; encrypted-media; picture-in-picture"
                    allowFullScreen
                    className="w-full h-full border-0"
                  />
                ) : (
                  <video
                    key={siteMedia.aboutVideoUrl}
                    src={siteMedia.aboutVideoUrl}
                    poster={siteMedia.aboutThumbnailUrl}
                    controls
                    autoPlay
                    playsInline
                    className="w-full h-full object-contain"
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
