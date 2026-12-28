import { NextRequest, NextResponse } from "next/server";
import {
  BigDataCloudResponse,
  extractPlaceFromBigDataCloud,
  extractPlaceFromNominatim,
  extractPlaceOptionsFromBigDataCloud,
  extractPlaceOptionsFromNominatim,
  extractPlaceOptionsFromOverpass,
  extractPlaceOptionsFromPhoton,
  getLocalPoolSuggestions,
  mergePlaceOptions,
  NominatimResponse,
  OverpassResponse,
  PhotonResponse,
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

  const photonUrl = `https://photon.komoot.io/reverse?lat=${encodeURIComponent(
    String(lat)
  )}&lon=${encodeURIComponent(String(lon))}&limit=8&lang=en`;

  // Small-circle OSM scan: places (including locality/hamlet), residential colonies, and bus stops
  const overpassQuery = `[out:json][timeout:4];(nwr["place"](around:4500,${lat},${lon});node["highway"="bus_stop"]["name"](around:2000,${lat},${lon});way["landuse"="residential"]["name"](around:2500,${lat},${lon}););out center 25;`;
  const overpassUrl = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(overpassQuery)}`;

  const bdcUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(
    String(lat)
  )}&longitude=${encodeURIComponent(String(lon))}&localityLanguage=en`;

  const [nomSettled, photonSettled, overpassSettled, bdcSettled] = await Promise.allSettled([
    fetch(nomUrl, {
      headers: {
        "User-Agent": "MAK-Indoor-Pool-Booking/1.0",
        "Accept-Language": "en",
      },
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    }).then(async (res) => (res.ok ? ((await res.json()) as NominatimResponse) : null)),
    fetch(photonUrl, {
      headers: { "User-Agent": "MAK-Indoor-Pool-Booking/1.0" },
      signal: AbortSignal.timeout(4500),
      cache: "no-store",
    }).then(async (res) => (res.ok ? ((await res.json()) as PhotonResponse) : null)),
    fetch(overpassUrl, {
      headers: { "User-Agent": "MAK-Indoor-Pool-Booking/1.0" },
      signal: AbortSignal.timeout(4500),
      cache: "no-store",
    }).then(async (res) => (res.ok ? ((await res.json()) as OverpassResponse) : null)),
    fetch(bdcUrl, {
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    }).then(async (res) => (res.ok ? ((await res.json()) as BigDataCloudResponse) : null)),
  ]);

  const nomJson = nomSettled.status === "fulfilled" ? nomSettled.value : null;
  const photonJson = photonSettled.status === "fulfilled" ? photonSettled.value : null;
  const overpassJson = overpassSettled.status === "fulfilled" ? overpassSettled.value : null;
  const bdcJson = bdcSettled.status === "fulfilled" ? bdcSettled.value : null;

  const overpassOptions = extractPlaceOptionsFromOverpass(overpassJson, lat, lon);
  const nomOptions = extractPlaceOptionsFromNominatim(nomJson);
  const photonOptions = extractPlaceOptionsFromPhoton(photonJson, lat, lon);
  const bdcOptions = extractPlaceOptionsFromBigDataCloud(bdcJson);
  const localPoolOptions = getLocalPoolSuggestions(lat, lon);

  // Rank pinpoint local matches (< 0.8 km), then containing Nominatim boundary places,
  // then local Moonniyur/Pool wards, remaining Overpass settlements, Photon & BigDataCloud.
  const veryCloseOverpass = overpassOptions.filter(
    (opt) => typeof opt.distanceKm === "number" && opt.distanceKm <= 0.8
  );
  const veryCloseLocalPool = localPoolOptions.filter(
    (opt) => typeof opt.distanceKm === "number" && opt.distanceKm <= 1.5
  );
  const nomLocal = nomOptions.filter(
    (opt) => opt.label !== "District" && opt.label !== "Taluk / Area"
  );
  const nomBroader = nomOptions.filter(
    (opt) => opt.label === "Taluk / Area" || opt.label === "District"
  );

  const pinpointOverpass = veryCloseOverpass[0]?.name;
  const pinpointLocal = localPoolOptions.find(
    (opt) => typeof opt.distanceKm === "number" && opt.distanceKm <= 0.5
  )?.name;

  const primaryPlace =
    pinpointOverpass ||
    pinpointLocal ||
    extractPlaceFromNominatim(nomJson) ||
    overpassOptions[0]?.name ||
    localPoolOptions[0]?.name ||
    nomLocal[0]?.name ||
    photonOptions[0]?.name ||
    extractPlaceFromBigDataCloud(bdcJson) ||
    "";

  const primaryMatch = primaryPlace
    ? veryCloseLocalPool.find((o) => o.name.toLowerCase() === primaryPlace.toLowerCase()) ||
      nomOptions.find((o) => o.name.toLowerCase() === primaryPlace.toLowerCase()) ||
      overpassOptions.find((o) => o.name.toLowerCase() === primaryPlace.toLowerCase()) ||
      localPoolOptions.find((o) => o.name.toLowerCase() === primaryPlace.toLowerCase()) ||
      photonOptions.find((o) => o.name.toLowerCase() === primaryPlace.toLowerCase()) ||
      bdcOptions.find((o) => o.name.toLowerCase() === primaryPlace.toLowerCase()) ||
      { name: primaryPlace, label: "Detected Place" }
    : null;

  const primaryEntry: PlaceSuggestion[] = primaryMatch ? [primaryMatch] : [];

  const options: PlaceSuggestion[] = mergePlaceOptions(
    veryCloseOverpass,
    primaryEntry,
    veryCloseLocalPool,
    localPoolOptions,
    nomLocal,
    overpassOptions.slice(0, 6),
    photonOptions,
    nomBroader,
    bdcOptions
  ).slice(0, 22);

  if (primaryPlace) {
    const source =
      pinpointOverpass
        ? "overpass"
        : nomOptions.length > 0
          ? "nominatim"
          : overpassOptions.length > 0
            ? "overpass"
            : localPoolOptions.length > 0
              ? "local"
              : photonOptions.length > 0
                ? "photon"
                : "bigdatacloud";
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
