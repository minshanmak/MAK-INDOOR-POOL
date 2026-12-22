export interface SiteMediaConfig {
  heroVideoUrl: string;
  heroPosterUrl: string;
  aboutThumbnailUrl: string;
  aboutVideoUrl: string;
  mainPoolPhotoUrl: string;
  kidsPoolPhotoUrl: string;
}

export const DEFAULT_SITE_MEDIA: SiteMediaConfig = {
  heroVideoUrl: "/videos/hero-bg.mp4",
  heroPosterUrl: "/images/hero-video-poster.jpg",
  aboutThumbnailUrl:
    "https://images.unsplash.com/photo-1576013551627-0cc20b96c2a7?auto=format&fit=crop&w=1200&q=80",
  aboutVideoUrl: "/videos/hero-bg.mp4",
  mainPoolPhotoUrl:
    "https://images.unsplash.com/photo-1576013551627-0cc20b96c2a7?auto=format&fit=crop&w=1200&q=80",
  kidsPoolPhotoUrl:
    "https://images.unsplash.com/photo-1519046904884-53103b34b206?auto=format&fit=crop&w=1200&q=80",
};

const MAX_SITE_URL_LEN = 500;
const MAX_SITE_IMAGE_DATA_LEN = 460_000;

export function isValidSiteImageSrc(src: string): boolean {
  const trimmed = String(src ?? "").trim();
  if (!trimmed) return false;

  if (trimmed.startsWith("data:")) {
    return (
      trimmed.length <= MAX_SITE_IMAGE_DATA_LEN &&
      /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)
    );
  }

  if (trimmed.length > MAX_SITE_URL_LEN || /\s/.test(trimmed)) return false;
  return /^https?:\/\/.+/i.test(trimmed) || /^\/[^\s/].*/.test(trimmed);
}

export function isValidSiteVideoSrc(src: string): boolean {
  const trimmed = String(src ?? "").trim();
  if (!trimmed || trimmed.length > MAX_SITE_URL_LEN || /\s/.test(trimmed)) return false;
  return /^https?:\/\/.+/i.test(trimmed) || /^\/[^\s/].*/.test(trimmed);
}

/**
 * Extracts a safe YouTube embed URL if the given URL is a YouTube watch/short/embed link.
 */
export function getYouTubeEmbedUrl(
  url: string,
  options?: { mutedLoop?: boolean }
): string | null {
  const trimmed = String(url ?? "").trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    const host = u.hostname.replace(/^www\./, "").toLowerCase();
    let videoId = "";
    if (host === "youtu.be") {
      videoId = u.pathname.slice(1).split("/")[0] || "";
    } else if (host === "youtube.com" || host === "m.youtube.com") {
      if (u.pathname === "/watch") {
        videoId = u.searchParams.get("v") || "";
      } else if (u.pathname.startsWith("/shorts/")) {
        videoId = u.pathname.split("/")[2] || "";
      } else if (u.pathname.startsWith("/embed/")) {
        videoId = u.pathname.split("/")[2] || "";
      }
    }
    if (videoId && /^[A-Za-z0-9_-]{6,20}$/.test(videoId)) {
      return options?.mutedLoop
        ? `https://www.youtube.com/embed/${videoId}?autoplay=1&mute=1&loop=1&playlist=${videoId}&rel=0`
        : `https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0`;
    }
  } catch {
    return null;
  }
  return null;
}

export function parseSiteMedia(rawJson: string | null | undefined): SiteMediaConfig {
  if (!rawJson) return { ...DEFAULT_SITE_MEDIA };
  try {
    const parsed = JSON.parse(rawJson);
    if (parsed && typeof parsed === "object") {
      return {
        heroVideoUrl: isValidSiteVideoSrc(parsed.heroVideoUrl)
          ? String(parsed.heroVideoUrl).trim()
          : DEFAULT_SITE_MEDIA.heroVideoUrl,
        heroPosterUrl: isValidSiteImageSrc(parsed.heroPosterUrl)
          ? String(parsed.heroPosterUrl).trim()
          : DEFAULT_SITE_MEDIA.heroPosterUrl,
        aboutThumbnailUrl: isValidSiteImageSrc(parsed.aboutThumbnailUrl)
          ? String(parsed.aboutThumbnailUrl).trim()
          : DEFAULT_SITE_MEDIA.aboutThumbnailUrl,
        aboutVideoUrl: isValidSiteVideoSrc(parsed.aboutVideoUrl)
          ? String(parsed.aboutVideoUrl).trim()
          : DEFAULT_SITE_MEDIA.aboutVideoUrl,
        mainPoolPhotoUrl: isValidSiteImageSrc(parsed.mainPoolPhotoUrl)
          ? String(parsed.mainPoolPhotoUrl).trim()
          : DEFAULT_SITE_MEDIA.mainPoolPhotoUrl,
        kidsPoolPhotoUrl: isValidSiteImageSrc(parsed.kidsPoolPhotoUrl)
          ? String(parsed.kidsPoolPhotoUrl).trim()
          : DEFAULT_SITE_MEDIA.kidsPoolPhotoUrl,
      };
    }
  } catch (err) {
    console.error("Failed to parse site media JSON", err);
  }
  return { ...DEFAULT_SITE_MEDIA };
}

export function validateSiteMediaPayload(raw: unknown): {
  valid: boolean;
  serialized?: string;
  data?: SiteMediaConfig;
  error?: string;
} {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return { valid: false, error: "Site media data must be valid JSON." };
    }
  }

  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return { valid: false, error: "Site media configuration must be an object." };
  }

  const input = obj as Record<string, any>;
  const normalized: SiteMediaConfig = {
    heroVideoUrl: String(input.heroVideoUrl ?? DEFAULT_SITE_MEDIA.heroVideoUrl).trim(),
    heroPosterUrl: String(input.heroPosterUrl ?? DEFAULT_SITE_MEDIA.heroPosterUrl).trim(),
    aboutThumbnailUrl: String(
      input.aboutThumbnailUrl ?? DEFAULT_SITE_MEDIA.aboutThumbnailUrl
    ).trim(),
    aboutVideoUrl: String(input.aboutVideoUrl ?? DEFAULT_SITE_MEDIA.aboutVideoUrl).trim(),
    mainPoolPhotoUrl: String(
      input.mainPoolPhotoUrl ?? DEFAULT_SITE_MEDIA.mainPoolPhotoUrl
    ).trim(),
    kidsPoolPhotoUrl: String(
      input.kidsPoolPhotoUrl ?? DEFAULT_SITE_MEDIA.kidsPoolPhotoUrl
    ).trim(),
  };

  if (!isValidSiteVideoSrc(normalized.heroVideoUrl)) {
    return {
      valid: false,
      error: "Hero video URL must start with https://, http://, or / (no spaces).",
    };
  }
  if (!isValidSiteImageSrc(normalized.heroPosterUrl)) {
    return {
      valid: false,
      error: "Hero poster photo must be a valid image URL or uploaded photo.",
    };
  }
  if (!isValidSiteImageSrc(normalized.aboutThumbnailUrl)) {
    return {
      valid: false,
      error: "About section thumbnail must be a valid image URL or uploaded photo.",
    };
  }
  if (!isValidSiteVideoSrc(normalized.aboutVideoUrl)) {
    return {
      valid: false,
      error: "About section video URL must start with https://, http://, or / (no spaces).",
    };
  }
  if (!isValidSiteImageSrc(normalized.mainPoolPhotoUrl)) {
    return {
      valid: false,
      error: "Main Pool photo must be a valid image URL or uploaded photo.",
    };
  }
  if (!isValidSiteImageSrc(normalized.kidsPoolPhotoUrl)) {
    return {
      valid: false,
      error: "Kids Pool photo must be a valid image URL or uploaded photo.",
    };
  }

  return {
    valid: true,
    data: normalized,
    serialized: JSON.stringify(normalized),
  };
}
