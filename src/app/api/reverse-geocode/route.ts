import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

interface NominatimResponse {
  name?: string;
  address?: Record<string, string | undefined>;
}

interface BigDataCloudResponse {
  locality?: string;
  city?: string;
  principalSubdivision?: string;
}

export function extractPlaceFromNominatim(data: NominatimResponse | null | undefined): string {
  const addr = data?.address;
  if (!addr) return "";

  const candidates = [
    addr.village,
    addr.town,
    addr.municipality,
    addr.suburb,
    addr.city,
    addr.city_district,
    addr.neighbourhood,
    addr.hamlet,
    addr.county,
    addr.state_district,
    addr.state,
    data?.name,
  ];

  for (const candidate of candidates) {
    const cleaned = candidate?.trim();
    if (cleaned) return cleaned;
  }
  return "";
}

export function extractPlaceFromBigDataCloud(
  data: BigDataCloudResponse | null | undefined
): string {
  const candidates = [data?.locality, data?.city, data?.principalSubdivision];
  for (const candidate of candidates) {
    const cleaned = candidate?.trim();
    if (cleaned) return cleaned;
  }
  return "";
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const latRaw = searchParams.get("lat");
  const lonRaw = searchParams.get("lon");

  if (latRaw === null || lonRaw === null || latRaw.trim() === "" || lonRaw.trim() === "") {
    return NextResponse.json(
      { error: "Missing latitude or longitude coordinates." },
      { status: 400 }
    );
  }

  const lat = Number(latRaw);
  const lon = Number(lonRaw);

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return NextResponse.json(
      { error: "Invalid latitude or longitude coordinates." },
      { status: 400 }
    );
  }

  // Primary: OpenStreetMap Nominatim (gives accurate town/village/panchayat names)
  try {
    const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      String(lat)
    )}&lon=${encodeURIComponent(String(lon))}&zoom=14&addressdetails=1`;

    const nomRes = await fetch(nomUrl, {
      headers: {
        "User-Agent": "MAK-Indoor-Pool-Booking/1.0",
        "Accept-Language": "en",
      },
      signal: AbortSignal.timeout(6000),
      cache: "no-store",
    });

    if (nomRes.ok) {
      const nomJson = (await nomRes.json()) as NominatimResponse;
      const place = extractPlaceFromNominatim(nomJson);
      if (place) {
        return NextResponse.json({ place, source: "nominatim" });
      }
    }
  } catch {
    // Fall through to secondary geocoder
  }

  // Fallback: BigDataCloud reverse geocoding
  try {
    const bdcUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(
      String(lat)
    )}&longitude=${encodeURIComponent(String(lon))}&localityLanguage=en`;

    const bdcRes = await fetch(bdcUrl, {
      signal: AbortSignal.timeout(6000),
      cache: "no-store",
    });

    if (bdcRes.ok) {
      const bdcJson = (await bdcRes.json()) as BigDataCloudResponse;
      const place = extractPlaceFromBigDataCloud(bdcJson);
      if (place) {
        return NextResponse.json({ place, source: "bigdatacloud" });
      }
    }
  } catch {
    // Fall through to graceful error
  }

  return NextResponse.json(
    { error: "Could not detect your town automatically. Please type it manually." },
    { status: 502 }
  );
}
