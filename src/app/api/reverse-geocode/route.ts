import { NextRequest, NextResponse } from "next/server";
import {
  BigDataCloudResponse,
  extractPlaceFromBigDataCloud,
  extractPlaceFromNominatim,
  extractPlaceOptionsFromBigDataCloud,
  extractPlaceOptionsFromNominatim,
  mergePlaceOptions,
  NominatimResponse,
  PlaceSuggestion,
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

  const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
    String(lat)
  )}&lon=${encodeURIComponent(String(lon))}&zoom=18&addressdetails=1`;

  const bdcUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(
    String(lat)
  )}&longitude=${encodeURIComponent(String(lon))}&localityLanguage=en`;

  const [nomSettled, bdcSettled] = await Promise.allSettled([
    fetch(nomUrl, {
      headers: {
        "User-Agent": "MAK-Indoor-Pool-Booking/1.0",
        "Accept-Language": "en",
      },
      signal: AbortSignal.timeout(5500),
      cache: "no-store",
    }).then(async (res) => {
      if (!res.ok) return null;
      return (await res.json()) as NominatimResponse;
    }),
    fetch(bdcUrl, {
      signal: AbortSignal.timeout(5500),
      cache: "no-store",
    }).then(async (res) => {
      if (!res.ok) return null;
      return (await res.json()) as BigDataCloudResponse;
    }),
  ]);

  const nomJson = nomSettled.status === "fulfilled" ? nomSettled.value : null;
  const bdcJson = bdcSettled.status === "fulfilled" ? bdcSettled.value : null;

  const nomOptions = extractPlaceOptionsFromNominatim(nomJson);
  const bdcOptions = extractPlaceOptionsFromBigDataCloud(bdcJson);
  const options: PlaceSuggestion[] = mergePlaceOptions(nomOptions, bdcOptions).slice(0, 8);

  const primaryPlace =
    extractPlaceFromNominatim(nomJson) ||
    extractPlaceFromBigDataCloud(bdcJson) ||
    options[0]?.name ||
    "";

  if (primaryPlace) {
    const source = nomOptions.length > 0 ? "nominatim" : "bigdatacloud";
    return NextResponse.json({
      place: primaryPlace,
      options: options.length > 0 ? options : [{ name: primaryPlace, label: "Place" }],
      source,
    });
  }

  return NextResponse.json(
    { error: "Could not detect your town automatically. Please type it manually." },
    { status: 502 }
  );
}
