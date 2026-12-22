"use client";

import React, { useId, useState } from "react";
import Link from "next/link";
import {
  Eye,
  Film,
  Images,
  Play,
  RefreshCw,
  Save,
  Upload,
  Waves,
  X,
} from "lucide-react";
import { compressImageFile } from "@/lib/client-image";
import {
  DEFAULT_SITE_MEDIA,
  getYouTubeEmbedUrl,
  isValidSiteImageSrc,
  isValidSiteVideoSrc,
  SiteMediaConfig,
} from "@/lib/site-media";

interface SiteMediaManagerProps {
  media: SiteMediaConfig;
  onChange: (next: SiteMediaConfig) => void;
  onFeedback: (fb: { type: "success" | "error"; msg: string } | null) => void;
}

interface ImageFieldControlProps {
  label: string;
  value: string;
  fallbackValue: string;
  onChange: (val: string) => void;
  placeholder: string;
}

function MediaImageControl({
  label,
  value,
  fallbackValue,
  onChange,
  placeholder,
}: ImageFieldControlProps) {
  const inputId = useId();
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState<string | null>(null);

  const isDataUrl = value.trim().startsWith("data:image/");
  const valid = isValidSiteImageSrc(value);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadErr(null);
    setUploading(true);
    try {
      const compressed = await compressImageFile(file, {
        maxWidth: 1280,
        maxHeight: 800,
        squareCrop: false,
        maxDataUrlLength: 440_000,
      });
      onChange(compressed);
    } catch (err: any) {
      setUploadErr(err?.message || "Failed to process image.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-1.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <label className="font-semibold text-slate-700">{label}</label>
        <div className="flex items-center gap-1.5">
          <input
            id={inputId}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleUpload}
            className="sr-only"
          />
          <label
            htmlFor={inputId}
            className="px-2.5 py-1 bg-white hover:border-[#245bcb] hover:text-[#245bcb] text-slate-700 border border-slate-200 rounded-lg font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
          >
            <Upload className="w-3 h-3" />
            <span>{uploading ? "Optimizing..." : "Upload photo"}</span>
          </label>
          {value !== fallbackValue && (
            <button
              type="button"
              onClick={() => {
                setUploadErr(null);
                onChange(fallbackValue);
              }}
              className="px-2 py-1 text-slate-500 hover:text-slate-800 border border-slate-200 rounded-lg font-medium"
              title="Restore default photo"
            >
              Default
            </button>
          )}
        </div>
      </div>

      {isDataUrl ? (
        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 font-medium">
          <span>Custom photo uploaded &amp; compressed</span>
          <button
            type="button"
            onClick={() => onChange(fallbackValue)}
            className="text-emerald-800 hover:text-rose-700 font-semibold inline-flex items-center gap-1"
          >
            <X className="w-3 h-3" />
            Reset
          </button>
        </div>
      ) : (
        <input
          type="text"
          value={value}
          onChange={(e) => {
            setUploadErr(null);
            onChange(e.target.value);
          }}
          placeholder={placeholder}
          className={`w-full px-3 py-2 bg-slate-50/80 border rounded-xl font-medium text-slate-900 ${
            !valid ? "border-rose-400 bg-rose-50/40" : "border-slate-200"
          }`}
        />
      )}

      {(uploadErr || !valid) && (
        <p className="text-[11px] font-medium text-rose-600">
          {uploadErr || "Enter a valid image URL (https://... or /images/...) or upload a photo."}
        </p>
      )}
    </div>
  );
}

interface VideoFieldControlProps {
  label: string;
  value: string;
  fallbackValue: string;
  onChange: (val: string) => void;
  placeholder: string;
  onFeedback?: (fb: { type: "success" | "error"; msg: string } | null) => void;
}

const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

function MediaVideoControl({
  label,
  value,
  fallbackValue,
  onChange,
  placeholder,
  onFeedback,
}: VideoFieldControlProps) {
  const inputId = useId();
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState<string | null>(null);

  const valid = isValidSiteVideoSrc(value);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (file.size <= 0) {
      setUploadErr("Selected video file is empty.");
      return;
    }
    if (file.size > MAX_VIDEO_BYTES) {
      setUploadErr("Video must be 50 MB or smaller. For larger clips, paste a hosted URL or YouTube link.");
      return;
    }

    setUploadErr(null);
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/admin/upload-video", {
        method: "POST",
        body: formData,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.url) {
        throw new Error(json?.error || "Video upload failed.");
      }
      onChange(json.url);
      onFeedback?.({
        type: "success",
        msg: "Video uploaded to draft. Click 'Save Changes' below to publish it live.",
      });
    } catch (err: any) {
      setUploadErr(err?.message || "Failed to upload video.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-1.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <label className="font-semibold text-slate-700">{label}</label>
        <div className="flex items-center gap-1.5">
          <input
            id={inputId}
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            onChange={handleUpload}
            disabled={uploading}
            className="sr-only"
          />
          <label
            htmlFor={inputId}
            className={`px-2.5 py-1 bg-white border border-slate-200 rounded-lg font-medium inline-flex items-center gap-1 transition-colors ${
              uploading
                ? "opacity-60 cursor-wait text-slate-500"
                : "hover:border-[#245bcb] hover:text-[#245bcb] text-slate-700 cursor-pointer"
            }`}
          >
            <Upload className="w-3 h-3" />
            <span>{uploading ? "Uploading..." : "Upload video"}</span>
          </label>
          {value !== fallbackValue && (
            <button
              type="button"
              onClick={() => {
                setUploadErr(null);
                onChange(fallbackValue);
              }}
              className="px-2 py-1 text-slate-500 hover:text-slate-800 border border-slate-200 rounded-lg font-medium"
              title="Restore default video"
            >
              Default
            </button>
          )}
        </div>
      </div>

      <input
        type="text"
        value={value}
        onChange={(e) => {
          setUploadErr(null);
          onChange(e.target.value);
        }}
        placeholder={placeholder}
        className={`w-full px-3 py-2 bg-slate-50/80 border rounded-xl font-medium text-slate-900 ${
          !valid ? "border-rose-400 bg-rose-50/40" : "border-slate-200"
        }`}
      />

      <p className="text-[11px] text-slate-500">
        MP4 / WebM / MOV up to 50 MB, or paste a video URL.
      </p>

      {(uploadErr || !valid) && (
        <p className="text-[11px] font-medium text-rose-600">
          {uploadErr || "Video URL must start with https://, http://, or / (no spaces)."}
        </p>
      )}
    </div>
  );
}

export default function SiteMediaManager({
  media,
  onChange,
  onFeedback,
}: SiteMediaManagerProps) {
  const [confirmReset, setConfirmReset] = useState(false);

  const aboutEmbedUrl = getYouTubeEmbedUrl(media.aboutVideoUrl, { mutedLoop: true });
  const heroVideoValid = isValidSiteVideoSrc(media.heroVideoUrl);
  const aboutVideoValid = isValidSiteVideoSrc(media.aboutVideoUrl);

  const updateField = <K extends keyof SiteMediaConfig>(
    key: K,
    val: SiteMediaConfig[K]
  ) => {
    onChange({ ...media, [key]: val });
  };

  const handleResetDefaults = () => {
    onChange({ ...DEFAULT_SITE_MEDIA });
    setConfirmReset(false);
    onFeedback({
      type: "success",
      msg: "Homepage videos & pool section photos reset to defaults. Click 'Save Changes' to publish.",
    });
  };

  return (
    <div className="space-y-5 border-b border-slate-200/80 pb-6">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h2 className="font-bold text-base text-slate-900">
            Homepage Videos &amp; Our Pools Media
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Edit the hero background video, About section auto-playing video, and Our Pools section photos.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Link
            href="/#about"
            target="_blank"
            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-medium inline-flex items-center gap-1.5"
          >
            <Eye className="w-3.5 h-3.5" />
            View homepage
          </Link>

          {confirmReset ? (
            <div className="inline-flex items-center gap-1.5 bg-rose-50 border border-rose-200 rounded-xl px-2.5 py-1 text-xs">
              <span className="font-medium text-rose-700">Reset media defaults?</span>
              <button
                type="button"
                onClick={handleResetDefaults}
                className="px-2 py-0.5 bg-rose-600 text-white rounded-lg font-medium"
              >
                Yes
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-2 py-0.5 text-slate-600 font-medium"
              >
                No
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="px-3 py-1.5 border border-slate-200 text-slate-600 hover:bg-slate-50 rounded-xl text-xs font-medium inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reset media
            </button>
          )}

          <button
            type="submit"
            className="px-3.5 py-1.5 bg-[#245bcb] hover:bg-[#184ba9] text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Save className="w-3.5 h-3.5" />
            Save changes
          </button>
        </div>
      </div>

      {/* 1. Hero Background Video & About Section Video Card */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Hero Background Video */}
        <div className="admin-card p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-lg bg-sky-50 text-[#245bcb] border border-sky-200/80 flex items-center justify-center shrink-0">
                <Film className="w-3.5 h-3.5" />
              </span>
              <div>
                <h3 className="font-semibold text-sm text-slate-900">Hero Background Video</h3>
                <p className="text-[11px] text-slate-500">Top full-screen looping MP4/WebM banner</p>
              </div>
            </div>
          </div>

          <div className="relative aspect-[16/10] rounded-xl overflow-hidden bg-slate-950 border border-slate-200">
            {heroVideoValid ? (
              <video
                key={media.heroVideoUrl}
                src={media.heroVideoUrl.trim()}
                controls
                autoPlay
                loop
                muted
                playsInline
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
                Enter a valid video URL to preview
              </div>
            )}
          </div>

          <MediaVideoControl
            label="Hero Video (Upload MP4/WebM or URL)"
            value={media.heroVideoUrl}
            fallbackValue={DEFAULT_SITE_MEDIA.heroVideoUrl}
            onChange={(val) => updateField("heroVideoUrl", val)}
            placeholder="/videos/hero-bg.mp4 or https://.../video.mp4"
            onFeedback={onFeedback}
          />
        </div>

        {/* About Section Video (Auto-plays continuously without tap) */}
        <div className="admin-card p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200/80 flex items-center justify-center shrink-0">
                <Play className="w-3.5 h-3.5" />
              </span>
              <div>
                <h3 className="font-semibold text-sm text-slate-900">
                  About Section Video
                </h3>
                <p className="text-[11px] text-slate-500">
                  Auto-plays continuously in the About card (and Hero Watch Tour)
                </p>
              </div>
            </div>
          </div>

          <div className="relative aspect-[16/10] rounded-xl overflow-hidden bg-slate-950 border border-slate-200">
            {aboutVideoValid ? (
              aboutEmbedUrl ? (
                <iframe
                  src={aboutEmbedUrl}
                  title="About Section Video Preview"
                  allow="autoplay; encrypted-media; picture-in-picture"
                  allowFullScreen
                  className="w-full h-full border-0"
                />
              ) : (
                <video
                  key={media.aboutVideoUrl}
                  src={media.aboutVideoUrl.trim()}
                  controls
                  autoPlay
                  loop
                  muted
                  playsInline
                  className="w-full h-full object-cover"
                />
              )
            ) : (
              <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
                Enter a valid video URL to preview
              </div>
            )}
          </div>

          <MediaVideoControl
            label="About Tour Video (Upload, URL, or YouTube)"
            value={media.aboutVideoUrl}
            fallbackValue={DEFAULT_SITE_MEDIA.aboutVideoUrl}
            onChange={(val) => updateField("aboutVideoUrl", val)}
            placeholder="/videos/hero-bg.mp4, https://.../tour.mp4, or YouTube link"
            onFeedback={onFeedback}
          />
        </div>
      </div>

      {/* 2. Our Pools Section Photos */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Waves className="w-4 h-4 text-[#245bcb]" />
          <div>
            <h3 className="font-bold text-sm text-slate-900">Our Pools Section Photos</h3>
            <p className="text-xs text-slate-500">
              Photos displayed on the Main Pool and Dedicated Shallow Kids Pool cards.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="admin-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-sm text-slate-900">Full-Length Main Pool</span>
              <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-semibold">
                Main Pool Card
              </span>
            </div>
            <div className="aspect-[16/10] rounded-xl overflow-hidden bg-slate-100 border border-slate-200">
              <img
                src={
                  isValidSiteImageSrc(media.mainPoolPhotoUrl)
                    ? media.mainPoolPhotoUrl.trim()
                    : DEFAULT_SITE_MEDIA.mainPoolPhotoUrl
                }
                alt="Main Pool preview"
                className="w-full h-full object-cover"
              />
            </div>
            <MediaImageControl
              label="Main Pool Photo"
              value={media.mainPoolPhotoUrl}
              fallbackValue={DEFAULT_SITE_MEDIA.mainPoolPhotoUrl}
              onChange={(val) => updateField("mainPoolPhotoUrl", val)}
              placeholder="https://... or /images/..."
            />
          </div>

          <div className="admin-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-sm text-slate-900">
                Dedicated Shallow Kids Pool
              </span>
              <span className="px-2 py-0.5 rounded-lg bg-sky-50 text-[#245bcb] border border-sky-200/80 text-[11px] font-semibold">
                Kids Pool Card
              </span>
            </div>
            <div className="aspect-[16/10] rounded-xl overflow-hidden bg-slate-100 border border-slate-200">
              <img
                src={
                  isValidSiteImageSrc(media.kidsPoolPhotoUrl)
                    ? media.kidsPoolPhotoUrl.trim()
                    : DEFAULT_SITE_MEDIA.kidsPoolPhotoUrl
                }
                alt="Kids Pool preview"
                className="w-full h-full object-cover"
              />
            </div>
            <MediaImageControl
              label="Kids Pool Photo"
              value={media.kidsPoolPhotoUrl}
              fallbackValue={DEFAULT_SITE_MEDIA.kidsPoolPhotoUrl}
              onChange={(val) => updateField("kidsPoolPhotoUrl", val)}
              placeholder="https://... or /images/..."
            />
          </div>
        </div>
      </div>

      {/* Divider Header hint for Gallery Grid below */}
      <div className="flex items-center gap-2 pt-1 text-xs text-slate-500">
        <Images className="w-3.5 h-3.5 text-[#245bcb]" />
        <span>Showcase Gallery Cards below appear in the Facility Tour gallery section.</span>
      </div>
    </div>
  );
}
