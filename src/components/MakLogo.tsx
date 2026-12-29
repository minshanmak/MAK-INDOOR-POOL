"use client";

import React from "react";

interface MakLogoProps {
  light?: boolean;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  variant?: "full" | "horizontal" | "mark" | "wordmark";
  showTagline?: boolean;
  className?: string;
  priority?: boolean;
}

const HEIGHT_CLASSES = {
  xs: "h-6",
  sm: "h-8 sm:h-9",
  md: "h-10",
  lg: "h-12 sm:h-14",
  xl: "h-16 sm:h-20",
} as const;

const WORDMARK_PRESETS = {
  xs: {
    title: "text-sm",
    gap: "mt-0.5 gap-1",
    line: "h-[1.5px] w-2.5",
    subtitle: "text-[8px] tracking-[0.14em]",
  },
  sm: {
    title: "text-base sm:text-lg",
    gap: "mt-0.5 sm:mt-1 gap-1.5",
    line: "h-[1.5px] w-3 sm:w-4",
    subtitle: "text-[8.5px] sm:text-[9.5px] tracking-[0.16em] sm:tracking-[0.18em]",
  },
  md: {
    title: "text-xl",
    gap: "mt-1 gap-1.5",
    line: "h-[2px] w-5",
    subtitle: "text-[10.5px] tracking-[0.18em]",
  },
  lg: {
    title: "text-2xl",
    gap: "mt-1.5 gap-2",
    line: "h-[2px] w-6",
    subtitle: "text-xs tracking-[0.2em]",
  },
  xl: {
    title: "text-[28px]",
    gap: "mt-1.5 gap-2",
    line: "h-[2px] w-7",
    subtitle: "text-xs tracking-[0.22em]",
  },
} as const;

export default function MakLogo({
  light = false,
  size = "md",
  variant = "full",
  showTagline = true,
  className = "",
  priority = false,
}: MakLogoProps) {
  // Use typographic wordmark on dark backgrounds or when explicitly requested (Admin Sidebar/Login & Dark Footer)
  if (light || variant === "wordmark") {
    const preset = WORDMARK_PRESETS[size] || WORDMARK_PRESETS.md;
    const textColor = light ? "text-white" : "text-[#002F67]";
    const subtitleColor = light ? "text-sky-100" : "text-[#002F67]";
    const lineRightGradient = light
      ? "bg-gradient-to-r from-transparent to-[#38BDF8]"
      : "bg-gradient-to-r from-transparent to-[#0284C7]";
    const lineLeftGradient = light
      ? "bg-gradient-to-l from-transparent to-[#38BDF8]"
      : "bg-gradient-to-l from-transparent to-[#0284C7]";

    return (
      <span
        className={`inline-flex flex-col items-center justify-center text-center select-none font-sans ${className}`}
      >
        <span
          className={`${preset.title} font-extrabold tracking-[0.06em] leading-none transition-colors ${textColor} ${light ? "group-hover:text-sky-200" : "group-hover:text-[#245bcb]"
            }`}
        >
          M.A.K
        </span>

        {showTagline && (
          <span className={`flex items-center justify-center ${preset.gap}`}>
            <span className={`${preset.line} rounded-full shrink-0 ${lineRightGradient}`} />
            <span
              className={`${preset.subtitle} font-bold uppercase leading-none whitespace-nowrap ${subtitleColor}`}
            >
              INDOOR POOL
            </span>
            <span className={`${preset.line} rounded-full shrink-0 ${lineLeftGradient}`} />
          </span>
        )}
      </span>
    );
  }

  // Light backgrounds (Public Navbar & Entry Pass) use the high-resolution transparent logo
  const heightClass = HEIGHT_CLASSES[size] || HEIGHT_CLASSES.md;

  return (
    <span className={`inline-flex items-center select-none ${className}`}>
      <img
        src="/images/mak-logo.png"
        alt="M.A.K Indoor Pool"
        className={`${heightClass} w-auto object-contain transition-transform duration-200 group-hover:scale-105`}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
      />
    </span>
  );
}
