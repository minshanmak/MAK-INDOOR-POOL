export interface PlaceSuggestion {
  name: string;
  label: string;
  distanceKm?: number;
}

export interface NominatimResponse {
  name?: string;
  address?: Record<string, string | undefined>;
}

export interface BigDataCloudLocalityItem {
  name?: string;
  description?: string;
  order?: number;
  adminLevel?: number;
}

export interface BigDataCloudResponse {
  locality?: string;
  city?: string;
  principalSubdivision?: string;
  countryName?: string;
  localityInfo?: {
    administrative?: BigDataCloudLocalityItem[];
    informative?: BigDataCloudLocalityItem[];
  };
}

export interface PhotonFeature {
  geometry?: {
    coordinates?: [number, number]; // [lon, lat]
  };
  properties?: {
    name?: string;
    locality?: string;
    district?: string;
    city?: string;
    county?: string;
    state?: string;
    osm_value?: string;
  };
}

export interface PhotonResponse {
  features?: PhotonFeature[];
}

export interface OverpassElement {
  lat?: number;
  lon?: number;
  center?: { lat?: number; lon?: number };
  tags?: {
    name?: string;
    "name:en"?: string;
    place?: string;
  };
}

export interface OverpassResponse {
  elements?: OverpassElement[];
}

export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export function formatDistanceLabel(distanceKm?: number): string {
  if (typeof distanceKm !== "number" || !Number.isFinite(distanceKm) || distanceKm < 0) {
    return "";
  }
  if (distanceKm < 1) {
    const meters = Math.max(50, Math.round((distanceKm * 1000) / 50) * 50);
    return `${meters} m`;
  }
  return `${distanceKm.toFixed(1)} km`;
}

function isUsablePlaceName(raw: string | undefined): raw is string {
  if (!raw) return false;
  const cleaned = raw.trim();
  if (!cleaned || cleaned.length > 48) return false;
  if (/^\d+$/.test(cleaned)) return false;
  // Filter out pure road/highway codes like NH66, SH28
  if (/^(NH|SH|AH)\s*-?\s*\d+$/i.test(cleaned)) return false;
  return true;
}

export function mergePlaceOptions(...lists: PlaceSuggestion[][]): PlaceSuggestion[] {
  const byKey = new Map<string, PlaceSuggestion>();

  for (const list of lists) {
    for (const item of list) {
      if (!isUsablePlaceName(item.name)) continue;
      const cleaned = item.name.trim();
      const key = cleaned.toLowerCase();
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, {
          name: cleaned,
          label: item.label,
          ...(typeof item.distanceKm === "number" ? { distanceKm: item.distanceKm } : {}),
        });
      } else if (
        existing.distanceKm === undefined &&
        typeof item.distanceKm === "number"
      ) {
        existing.distanceKm = item.distanceKm;
      }
    }
  }

  return Array.from(byKey.values());
}

export function extractPlaceOptionsFromNominatim(
  data: NominatimResponse | null | undefined
): PlaceSuggestion[] {
  const addr = data?.address;
  if (!addr) return [];

  const fields: Array<{ value?: string; label: string }> = [
    { value: addr.neighbourhood, label: "Locality" },
    { value: addr.quarter, label: "Locality" },
    { value: addr.hamlet, label: "Locality" },
    { value: addr.suburb, label: "Area" },
    { value: addr.village, label: "Village / Town" },
    { value: addr.town, label: "Town / City" },
    { value: addr.municipality, label: "Municipality" },
    { value: addr.city, label: "City" },
    { value: addr.city_district, label: "Area" },
    { value: addr.county, label: "Taluk / Area" },
    { value: addr.state_district, label: "District" },
    { value: data?.name, label: "Place" },
  ];

  const items: PlaceSuggestion[] = [];
  for (const f of fields) {
    if (isUsablePlaceName(f.value)) {
      items.push({ name: f.value.trim(), label: f.label });
    }
  }

  return mergePlaceOptions(items);
}

export function extractPlaceOptionsFromPhoton(
  data: PhotonResponse | null | undefined,
  originLat?: number,
  originLon?: number
): PlaceSuggestion[] {
  const features = data?.features;
  if (!Array.isArray(features) || features.length === 0) return [];

  const items: PlaceSuggestion[] = [];

  for (const feature of features) {
    const props = feature.properties;
    if (!props) continue;

    const coords = feature.geometry?.coordinates;
    const distanceKm =
      typeof originLat === "number" &&
      typeof originLon === "number" &&
      Array.isArray(coords) &&
      typeof coords[1] === "number" &&
      typeof coords[0] === "number"
        ? haversineDistanceKm(originLat, originLon, coords[1], coords[0])
        : undefined;

    const isPlaceFeature = [
      "neighbourhood",
      "quarter",
      "hamlet",
      "suburb",
      "village",
      "town",
      "city",
      "locality",
    ].includes((props.osm_value || "").toLowerCase());

    if (isPlaceFeature && isUsablePlaceName(props.name)) {
      items.push({
        name: props.name.trim(),
        label: "Nearby Place",
        distanceKm,
      });
    }
    if (isUsablePlaceName(props.locality)) {
      items.push({ name: props.locality.trim(), label: "Locality" });
    }
    if (isUsablePlaceName(props.district)) {
      items.push({ name: props.district.trim(), label: "Area" });
    }
    if (isUsablePlaceName(props.city)) {
      items.push({ name: props.city.trim(), label: "Town / City" });
    }
    if (isUsablePlaceName(props.county)) {
      items.push({ name: props.county.trim(), label: "Taluk / Area" });
    }
  }

  return mergePlaceOptions(items);
}

export function extractPlaceOptionsFromOverpass(
  data: OverpassResponse | null | undefined,
  originLat: number,
  originLon: number
): PlaceSuggestion[] {
  const elements = data?.elements;
  if (!Array.isArray(elements) || elements.length === 0) return [];

  const placeLabelMap: Record<string, string> = {
    neighbourhood: "Locality",
    quarter: "Locality",
    hamlet: "Locality",
    suburb: "Area",
    village: "Village",
    town: "Town",
    city: "City",
  };

  const raw: PlaceSuggestion[] = [];

  for (const el of elements) {
    const name = el.tags?.["name:en"] || el.tags?.name;
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (!isUsablePlaceName(name) || typeof lat !== "number" || typeof lon !== "number") {
      continue;
    }

    const placeType = (el.tags?.place || "").toLowerCase();
    raw.push({
      name: name.trim(),
      label: placeLabelMap[placeType] || "Nearby Place",
      distanceKm: haversineDistanceKm(originLat, originLon, lat, lon),
    });
  }

  raw.sort((a, b) => (a.distanceKm ?? 999) - (b.distanceKm ?? 999));
  return mergePlaceOptions(raw);
}

export function extractPlaceOptionsFromBigDataCloud(
  data: BigDataCloudResponse | null | undefined
): PlaceSuggestion[] {
  if (!data) return [];

  const items: PlaceSuggestion[] = [];
  const skipSet = new Set(
    [data.countryName, data.principalSubdivision]
      .filter(Boolean)
      .map((s) => s!.trim().toLowerCase())
  );

  const pushIfPlace = (raw: string | undefined, label: string) => {
    if (!isUsablePlaceName(raw)) return;
    const cleaned = raw.trim();
    if (skipSet.has(cleaned.toLowerCase())) return;
    items.push({ name: cleaned, label });
  };

  pushIfPlace(data.locality, "Locality / Town");
  pushIfPlace(data.city, "Town / City");

  const informative = data.localityInfo?.informative || [];
  for (const info of informative) {
    const desc = (info.description || "").toLowerCase();
    if (
      desc.includes("postal") ||
      desc.includes("time zone") ||
      desc.includes("country") ||
      desc.includes("continent")
    ) {
      continue;
    }
    pushIfPlace(info.name, "Nearby Area");
  }

  const admin = [...(data.localityInfo?.administrative || [])].sort(
    (a, b) => (b.adminLevel ?? 0) - (a.adminLevel ?? 0)
  );
  for (const adm of admin) {
    if ((adm.adminLevel ?? 0) < 5) continue;
    const label =
      (adm.adminLevel ?? 0) >= 8
        ? "Town / Village"
        : (adm.adminLevel ?? 0) >= 6
          ? "Taluk / Area"
          : "District";
    pushIfPlace(adm.name, label);
  }

  return mergePlaceOptions(items);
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
