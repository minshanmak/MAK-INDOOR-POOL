export interface NominatimResponse {
  name?: string;
  address?: Record<string, string | undefined>;
}

export interface BigDataCloudResponse {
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
