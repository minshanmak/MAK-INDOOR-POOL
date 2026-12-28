export interface PlaceSuggestion {
  name: string;
  label: string;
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

export function mergePlaceOptions(...lists: PlaceSuggestion[][]): PlaceSuggestion[] {
  const seen = new Set<string>();
  const merged: PlaceSuggestion[] = [];

  for (const list of lists) {
    for (const item of list) {
      const cleaned = item.name.trim();
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push({ name: cleaned, label: item.label });
    }
  }

  return merged;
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
    const cleaned = f.value?.trim();
    if (cleaned) {
      items.push({ name: cleaned, label: f.label });
    }
  }

  return mergePlaceOptions(items);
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
    const cleaned = raw?.trim();
    if (!cleaned) return;
    if (cleaned.length > 48) return;
    if (/^\d+$/.test(cleaned)) return;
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
