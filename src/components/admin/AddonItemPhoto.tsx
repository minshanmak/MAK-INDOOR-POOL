"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { ImagePlus, KeyRound, Package, ShoppingBag, Upload, X } from "lucide-react";
import { AddonCategory, normalizeAddonImageUrl } from "@/lib/addon-presets";
import { compressImageFile } from "@/lib/client-image";

interface AddonItemThumbnailProps {
  name: string;
  imageUrl?: string | null;
  category: AddonCategory;
  trackLocker?: boolean;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZE_CLASSES: Record<"sm" | "md" | "lg", { box: string; icon: string }> = {
  sm: { box: "w-9 h-9 rounded-lg", icon: "w-4 h-4" },
  md: { box: "w-11 h-11 rounded-xl", icon: "w-4 h-4" },
  lg: { box: "w-14 h-14 rounded-xl", icon: "w-5 h-5" },
};

const CATEGORY_TINTS: Record<AddonCategory, string> = {
  SALE: "bg-emerald-50 text-emerald-700 border-emerald-200/80",
  RENTAL: "bg-indigo-50 text-indigo-700 border-indigo-200/80",
  DEPOSIT: "bg-amber-50 text-amber-800 border-amber-200/80",
};

/**
 * Displays a counter item thumbnail with automatic fallback to a category icon.
 */
export function AddonItemThumbnail({
  name,
  imageUrl,
  category,
  trackLocker = false,
  size = "md",
  className = "",
}: AddonItemThumbnailProps) {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [imageUrl]);

  const dims = SIZE_CLASSES[size];
  const cleanSrc = imageUrl?.trim() || "";
  const showImage = Boolean(cleanSrc) && !hasError;

  if (showImage) {
    return (
      <div
        className={`${dims.box} border border-slate-200/90 bg-white overflow-hidden shrink-0 shadow-xs ${className}`}
      >
        <img
          src={cleanSrc}
          alt={name || "Counter item"}
          loading="lazy"
          onError={() => setHasError(true)}
          className="w-full h-full object-cover block"
        />
      </div>
    );
  }

  const FallbackIcon =
    trackLocker || category === "DEPOSIT"
      ? KeyRound
      : category === "SALE"
      ? ShoppingBag
      : Package;

  return (
    <div
      className={`${dims.box} border ${CATEGORY_TINTS[category] || CATEGORY_TINTS.RENTAL} flex items-center justify-center shrink-0 ${className}`}
      aria-hidden="true"
    >
      <FallbackIcon className={dims.icon} />
    </div>
  );
}

async function compressAddonPhoto(file: File): Promise<string> {
  const dataUrl = await compressImageFile(file, {
    maxWidth: 256,
    maxHeight: 256,
    squareCrop: true,
    maxDataUrlLength: 115_000,
  });
  const check = normalizeAddonImageUrl(dataUrl);
  if (!check.valid || !check.value) {
    throw new Error(check.error || "Compressed photo exceeded size limit.");
  }
  return check.value;
}

interface AddonPhotoFieldProps {
  name: string;
  category: AddonCategory;
  trackLocker?: boolean;
  value: string;
  onChange: (nextUrl: string) => void;
  compact?: boolean;
}

/**
 * Compact upload/URL photo picker following the Admin design system.
 */
export function AddonPhotoField({
  name,
  category,
  trackLocker = false,
  value,
  onChange,
  compact = false,
}: AddonPhotoFieldProps) {
  const inputId = useId();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isUploadedDataUrl = value.trim().startsWith("data:image/");
  const urlCheck = value.trim() ? normalizeAddonImageUrl(value) : { valid: true, value: null };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
      setError("Please choose a JPG, PNG, or WebP photo.");
      return;
    }

    setError(null);
    setProcessing(true);
    try {
      const compressed = await compressAddonPhoto(file);
      onChange(compressed);
    } catch (err: any) {
      setError(err?.message || "Could not process selected photo.");
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div
      className={`${
        compact ? "p-2.5 rounded-xl bg-slate-50/90" : "p-3 rounded-xl bg-white"
      } border border-slate-200/90 space-y-2`}
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative shrink-0">
          {value.trim() && urlCheck.valid ? (
            <AddonItemThumbnail
              name={name || "Item preview"}
              imageUrl={value}
              category={category}
              trackLocker={trackLocker}
              size="lg"
            />
          ) : (
            <div className="w-14 h-14 rounded-xl border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center text-slate-400">
              <ImagePlus className="w-5 h-5" />
            </div>
          )}
        </div>

        <div className="flex-1 min-w-[200px] space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              id={inputId}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleFileChange}
              className="sr-only"
            />
            <label
              htmlFor={inputId}
              className="px-2.5 py-1.5 bg-white hover:border-[#245bcb] hover:text-[#245bcb] text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>
                {processing
                  ? "Optimizing..."
                  : value.trim()
                  ? "Change photo"
                  : "Upload photo"}
              </span>
            </label>

            {value.trim() && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  onChange("");
                }}
                className="px-2 py-1.5 bg-white hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-slate-500 border border-slate-200 rounded-xl text-xs font-medium inline-flex items-center gap-1 transition-colors"
              >
                <X className="w-3 h-3" />
                <span>Remove</span>
              </button>
            )}

            <span className="text-[11px] text-slate-500">
              Helps counter staff spot items quickly when selling
            </span>
          </div>

          {isUploadedDataUrl ? (
            <div className="text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1 inline-flex items-center gap-1.5">
              <span>Photo attached &amp; optimized (256x256)</span>
            </div>
          ) : (
            <input
              type="url"
              value={value}
              onChange={(e) => {
                setError(null);
                onChange(e.target.value);
              }}
              placeholder="Or paste photo URL (https://... or /images/...)"
              className={`w-full px-3 py-1.5 bg-slate-50/80 border rounded-xl text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-[#245bcb] ${
                value.trim() && !urlCheck.valid ? "border-rose-400 bg-rose-50/40" : "border-slate-200"
              }`}
            />
          )}

          {(error || (value.trim() && !urlCheck.valid && urlCheck.error)) && (
            <p className="text-[11px] font-medium text-rose-600">
              {error || urlCheck.error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
