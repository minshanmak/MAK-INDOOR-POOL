import { NextRequest, NextResponse } from "next/server";
import {
  BigDataCloudResponse,
  extractPlaceFromBigDataCloud,
  extractPlaceFromNominatim,
  NominatimResponse,
} from "@/lib/reverse-geocode";

export const dynamic = "force-dynamic";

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
