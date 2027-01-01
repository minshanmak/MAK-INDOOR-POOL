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
  type?: string;
  lat?: number;
  lon?: number;
  center?: { lat?: number; lon?: number };
  tags?: {
    name?: string;
    "name:en"?: string;
    place?: string;
    boundary?: string;
    admin_level?: string;
    "local_authority:IN"?: string;
  };
}

export interface OverpassResponse {
  elements?: OverpassElement[];
}

// M.A.K Indoor Pool anchor (Kalathingalpara / Kunnathparamba, Moonniyur)
export const MAK_POOL_COORDS = { lat: 11.0603, lon: 75.8932 };

interface PinnedLocality {
  name: string;
  label: string;
  lat: number;
  lon: number;
}

// Verified OSM coordinates around Moonniyur / M.A.K Indoor Pool
const PINNED_POOL_LOCALITIES: PinnedLocality[] = [
  { name: "Kalathingalpara", label: "Pool Locality", lat: 11.0603, lon: 75.8932 },
  { name: "Parakkavu", label: "Moonniyur Ward", lat: 11.0562, lon: 75.8942 },
  { name: "Salamath Nagar", label: "Moonniyur Ward", lat: 11.0645, lon: 75.8963 },
  { name: "Chinakkal", label: "Moonniyur Ward", lat: 11.0616, lon: 75.9 },
  { name: "Kunnathparamba", label: "Moonniyur Ward", lat: 11.0606, lon: 75.8833 },
  { name: "M.H. Nagar", label: "Moonniyur Ward", lat: 11.0686, lon: 75.8837 },
  { name: "Parakkadavu", label: "Moonniyur Ward", lat: 11.0545, lon: 75.904 },
  { name: "Alinchuvadu", label: "Nearby Place", lat: 11.0596, lon: 75.9059 },
  { name: "Kaliyattamukku", label: "Moonniyur Ward", lat: 11.0733, lon: 75.8822 },
  { name: "Thalappara", label: "Moonniyur Ward", lat: 11.0725, lon: 75.9027 },
  { name: "Velimukku", label: "Moonniyur Ward", lat: 11.0754, lon: 75.896 },
  { name: "Moonniyur", label: "Panchayat", lat: 11.0761, lon: 75.893 },
  { name: "Chuzhali", label: "Moonniyur Ward", lat: 11.0474, lon: 75.8832 },
  { name: "Kariparambu", label: "Nearby Place", lat: 11.0419, lon: 75.899 },
  { name: "Pathinarungal", label: "Nearby Place", lat: 11.0393, lon: 75.8894 },
  { name: "Ullanam North", label: "Nearby Place", lat: 11.0571, lon: 75.8718 },
  { name: "Thayyilappadi", label: "Nearby Place", lat: 11.0551, lon: 75.8723 },
  { name: "Chemmad", label: "Town / Area", lat: 11.0429, lon: 75.9127 },
  { name: "Mampuram", label: "Nearby Place", lat: 11.0454, lon: 75.9189 },
  { name: "VK Padi", label: "Nearby Place", lat: 11.0675, lon: 75.9232 },
  { name: "Alungal", label: "Moonniyur Ward", lat: 11.0903, lon: 75.8925 },
  { name: "Pappanur", label: "Nearby Place", lat: 11.0886, lon: 75.8867 },
  { name: "Padikkal", label: "Moonniyur Ward", lat: 11.0975, lon: 75.8942 },
  { name: "Chelari", label: "Moonniyur Ward", lat: 11.1145, lon: 75.899 },
  { name: "Tirurangadi", label: "Town", lat: 11.033, lon: 75.9171 },
  { name: "Parappanangadi", label: "Town", lat: 11.051, lon: 75.8651 },
];

// Official Moonniyur wards/localities without standalone ward polygon pins in OSM
const MOONNIYUR_WARD_LOCALITIES: PlaceSuggestion[] = [
  { name: "Ottapeedika", label: "Moonniyur Locality" },
  { name: "Odungattuchina", label: "Moonniyur Ward" },
  { name: "A.C. Bazar", label: "Moonniyur Ward" },
  { name: "Vellayippadam", label: "Moonniyur Ward" },
  { name: "Koottumuchi", label: "Nearby Locality" },
];

const REGIONAL_HUB_LOCALITIES: PlaceSuggestion[] = [
  { name: "Calicut", label: "City" },
  { name: "Kondotty", label: "Town" },
  { name: "Kottakkal", label: "Town" },
  { name: "Tanur", label: "Town" },
  { name: "Feroke", label: "Town" },
  { name: "Ramanattukara", label: "Town" },
  { name: "Malappuram", label: "Town" },
];

export const DEFAULT_STAFF_QUICK_PLACES = [
  "Moonniyur",
  "Kalathingalpara",
  "Chelari",
  "Chemmad",
  "Tirurangadi",
  "Parappanangadi",
  "Ottapeedika",
  "Salamath Nagar",
];

/**
 * Returns the deduplicated directory of Moonniyur wards, nearby localities, and regional towns
 * for fast front-desk autocomplete and quick selection.
 */
export function getLocalPlaceDirectory(): PlaceSuggestion[] {
  const seen = new Set<string>();
  const combined: PlaceSuggestion[] = [];
  for (const item of [
    ...PINNED_POOL_LOCALITIES,
    ...MOONNIYUR_WARD_LOCALITIES,
    ...REGIONAL_HUB_LOCALITIES,
  ]) {
    const key = item.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    combined.push({ name: item.name, label: item.label });
  }
  return combined;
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

function cleanPlaceLabelText(raw: string): string {
  const cleaned = raw
    .replace(/\s+(Grama\s+Panchayat|Block\s+Panchayath?|Taluk|District|Municipality)$/i, "")
    .replace(/^Salamathnagar$/i, "Salamath Nagar")
    .replace(/^Velimukku\s*west$/i, "Velimukku West")
    .replace(/^Kunnath\s*paramb[au]?$/i, "Kunnathparamba")
    .replace(/^Par[ae]kk?av[ou]?$/i, "Parakkavu")
    .replace(/^T(h)?alappara$/i, "Thalappara")
    .replace(/^Thiroorangadi$/i, "Tirurangadi")
    .trim();
  if (!cleaned) return "";
  return cleaned.charAt(0) === cleaned.charAt(0).toLowerCase()
    ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
    : cleaned;
}

function isUsablePlaceName(raw: string | undefined): raw is string {
  if (!raw) return false;
  const cleaned = cleanPlaceLabelText(raw);
  if (!cleaned || cleaned.length > 48) return false;
  if (/^\d+$/.test(cleaned)) return false;
  if (/^(NH|SH|AH)\s*-?\s*\d+$/i.test(cleaned)) return false;
  if (
    /\b(school|amlp|amup|gmlps|hospital|clinic|masjid|mosque|temple|church|anganavadi|anganwadi|akshaya|turf|shop|colony|subcontinent|continent|railway|galleria|constituency|election|ward\s+\d+)\b/i.test(
      cleaned
    )
  ) {
    return false;
  }
  return true;
}

function normalizePlaceKey(raw: string): string {
  const cleaned = cleanPlaceLabelText(raw);
  return cleaned
    .toLowerCase()
    .replace(/[\s.\-_]+/g, "")
    .replace(/talappara/g, "thalappara");
}

export function getLocalPoolSuggestions(lat: number, lon: number): PlaceSuggestion[] {
  const distFromPool = haversineDistanceKm(lat, lon, MAK_POOL_COORDS.lat, MAK_POOL_COORDS.lon);
  if (distFromPool > 12) return [];

  const pinned = PINNED_POOL_LOCALITIES.map((loc) => ({
    name: loc.name,
    label: loc.label,
    distanceKm: haversineDistanceKm(lat, lon, loc.lat, loc.lon),
  }))
    .filter((loc) => loc.distanceKm <= 6.5)
    .sort((a, b) => a.distanceKm - b.distanceKm);

  if (distFromPool <= 6) {
    return mergePlaceOptions(pinned, MOONNIYUR_WARD_LOCALITIES);
  }
  return mergePlaceOptions(pinned);
}

export function searchLocalPoolSuggestions(query: string): PlaceSuggestion[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, " ");
  if (q.length < 2) return [];

  const allLocal: PlaceSuggestion[] = mergePlaceOptions(
    PINNED_POOL_LOCALITIES.map(({ name, label }) => ({ name, label })),
    MOONNIYUR_WARD_LOCALITIES
  );

  return allLocal
    .filter((item) => {
      const normalized = item.name.toLowerCase();
      return normalized.includes(q) && normalized !== q;
    })
    .slice(0, 6);
}

export function mergePlaceOptions(...lists: PlaceSuggestion[][]): PlaceSuggestion[] {
  const byKey = new Map<string, PlaceSuggestion>();

  for (const list of lists) {
    for (const item of list) {
      if (!isUsablePlaceName(item.name)) continue;
      const cleaned = cleanPlaceLabelText(item.name);
      const key = normalizePlaceKey(cleaned);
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
      items.push({ name: cleanPlaceLabelText(f.value), label: f.label });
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

    const osmVal = (props.osm_value || "").toLowerCase();
    const isPlaceFeature = [
      "neighbourhood",
      "quarter",
      "hamlet",
      "suburb",
      "village",
      "town",
      "city",
      "locality",
      "local_authority",
    ].includes(osmVal);

    if (isPlaceFeature && isUsablePlaceName(props.name)) {
      items.push({
        name: cleanPlaceLabelText(props.name),
        label: osmVal === "local_authority" ? "Ward / Locality" : "Nearby Place",
        distanceKm,
      });
    }
    if (isUsablePlaceName(props.locality)) {
      items.push({ name: cleanPlaceLabelText(props.locality), label: "Locality" });
    }
    if (isUsablePlaceName(props.district)) {
      items.push({ name: cleanPlaceLabelText(props.district), label: "Area" });
    }
    if (isUsablePlaceName(props.city)) {
      items.push({ name: cleanPlaceLabelText(props.city), label: "Town / City" });
    }
    if (isUsablePlaceName(props.county)) {
      items.push({ name: cleanPlaceLabelText(props.county), label: "Taluk / Area" });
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
    locality: "Locality",
    isolated_dwelling: "Locality",
    yes: "Locality",
    suburb: "Area",
    village: "Village",
    town: "Town",
    city: "City",
  };

  // Exact polygon containing the user's coordinates (`is_in -> area`)
  const containingWards: PlaceSuggestion[] = [];
  const containingPanchayats: PlaceSuggestion[] = [];
  const nearbyNodes: PlaceSuggestion[] = [];

  for (const el of elements) {
    const rawName = el.tags?.["name:en"] || el.tags?.name;
    if (!isUsablePlaceName(rawName)) continue;
    const cleanedName = cleanPlaceLabelText(rawName);

    if (el.type === "area" && el.tags?.boundary === "local_authority") {
      const level = el.tags.admin_level || "";
      if (level === "10" || level === "9") {
        containingWards.push({ name: cleanedName, label: "Your Ward" });
      } else if (level === "8") {
        containingPanchayats.push({ name: cleanedName, label: "Panchayat / Town" });
      }
      continue;
    }

    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (typeof lat !== "number" || typeof lon !== "number") continue;

    let label = "Nearby Place";
    if (el.tags?.boundary === "local_authority") {
      label = "Ward / Locality";
    } else if (el.tags?.place) {
      label = placeLabelMap[el.tags.place.toLowerCase()] || "Locality";
    }

    nearbyNodes.push({
      name: cleanedName,
      label,
      distanceKm: haversineDistanceKm(originLat, originLon, lat, lon),
    });
  }

  nearbyNodes.sort((a, b) => (a.distanceKm ?? 999) - (b.distanceKm ?? 999));
  return mergePlaceOptions(containingWards, containingPanchayats, nearbyNodes);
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
    const cleaned = cleanPlaceLabelText(raw);
    if (skipSet.has(cleaned.toLowerCase())) return;
    items.push({ name: cleaned, label });
  };

  const admin = [...(data.localityInfo?.administrative || [])].sort(
    (a, b) => (b.adminLevel ?? 0) - (a.adminLevel ?? 0)
  );
  for (const adm of admin) {
    if ((adm.adminLevel ?? 0) < 6) continue;
    const label =
      (adm.adminLevel ?? 0) >= 8
        ? "Town / Panchayat"
        : (adm.adminLevel ?? 0) >= 6
          ? "Taluk / Area"
          : "District";
    pushIfPlace(adm.name, label);
  }

  pushIfPlace(data.locality, "Locality / Town");
  pushIfPlace(data.city, "Town / City");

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
    if (isUsablePlaceName(candidate)) {
      return cleanPlaceLabelText(candidate);
    }
  }
  return "";
}

export function extractPlaceFromBigDataCloud(
  data: BigDataCloudResponse | null | undefined
): string {
  const options = extractPlaceOptionsFromBigDataCloud(data);
  if (options.length > 0) return options[0].name;
  const candidates = [data?.locality, data?.city, data?.principalSubdivision];
  for (const candidate of candidates) {
    if (isUsablePlaceName(candidate)) return cleanPlaceLabelText(candidate);
  }
  return "";
}
