import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  extractPlaceFromBigDataCloud,
  extractPlaceFromNominatim,
  extractPlaceOptionsFromNominatim,
  extractPlaceOptionsFromOverpass,
  formatDistanceLabel,
  getLocalPoolSuggestions,
  haversineDistanceKm,
  searchLocalPoolSuggestions,
} from "@/lib/reverse-geocode";
import { GET } from "@/app/api/reverse-geocode/route";

describe("Reverse Geocode API (/api/reverse-geocode)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("extracts preferred local place names, distance labels, and Overpass nearby places sorted closest-first", () => {
    expect(
      extractPlaceFromNominatim({
        address: {
          village: "Moonniyur",
          county: "Tirurangadi",
          state_district: "Malappuram",
        },
      })
    ).toBe("Moonniyur");

    expect(
      extractPlaceFromNominatim({
        address: {
          town: "Tirurangadi",
          state: "Kerala",
        },
      })
    ).toBe("Tirurangadi");

    expect(
      extractPlaceFromBigDataCloud({
        locality: "Chelari",
        city: "Malappuram",
      })
    ).toBe("Chelari");

    expect(
      extractPlaceOptionsFromNominatim({
        address: {
          neighbourhood: "Velimukku",
          village: "Moonniyur",
          town: "Moonniyur",
          county: "Tirurangadi",
          state_district: "Malappuram",
        },
      })
    ).toEqual([
      { name: "Velimukku", label: "Locality" },
      { name: "Moonniyur", label: "Village / Town" },
      { name: "Tirurangadi", label: "Taluk / Area" },
      { name: "Malappuram", label: "District" },
    ]);

    expect(formatDistanceLabel(0.3)).toBe("300 m");
    expect(formatDistanceLabel(2.4)).toBe("2.4 km");
    expect(haversineDistanceKm(11.05, 75.89, 11.05, 75.89)).toBe(0);

    const overpassList = extractPlaceOptionsFromOverpass(
      {
        elements: [
          { lat: 11.068, lon: 75.915, tags: { name: "Tirurangadi", place: "town" } },
          { lat: 11.052, lon: 75.891, tags: { name: "Moonniyur", place: "village" } },
        ],
      },
      11.05,
      75.89
    );
    expect(overpassList[0].name).toBe("Moonniyur");
    expect(overpassList[1].name).toBe("Tirurangadi");
    expect(overpassList[0].distanceKm).toBeLessThan(overpassList[1].distanceKm!);

    // Localities near M.A.K Indoor Pool (Kalathingalpara, Moonniyur)
    const poolNearby = getLocalPoolSuggestions(11.0603, 75.8932);
    const poolNames = poolNearby.map((p) => p.name);
    expect(poolNames).toContain("Kalathingalpara");
    expect(poolNames).toContain("Salamath Nagar");
    expect(poolNames).toContain("Ottapeedika");
    expect(getLocalPoolSuggestions(10.0, 76.3)).toEqual([]);

    expect(searchLocalPoolSuggestions("sal").map((p) => p.name)).toContain("Salamath Nagar");
    expect(searchLocalPoolSuggestions("otta").map((p) => p.name)).toContain("Ottapeedika");

    const wardOverpass = extractPlaceOptionsFromOverpass(
      {
        elements: [
          {
            type: "area",
            tags: {
              boundary: "local_authority",
              admin_level: "10",
              name: "Salamathnagar",
            },
          },
          {
            type: "area",
            tags: {
              boundary: "local_authority",
              admin_level: "8",
              name: "Moonniyur",
            },
          },
        ],
      },
      11.0644,
      75.8963
    );
    expect(wardOverpass).toEqual([
      { name: "Salamath Nagar", label: "Your Ward" },
      { name: "Moonniyur", label: "Panchayat / Town" },
    ]);
  });

  it("rejects missing or out-of-range coordinates with 400", async () => {
    const missing = await GET(new NextRequest("http://localhost:3000/api/reverse-geocode"));
    expect(missing.status).toBe(400);

    const invalid = await GET(
      new NextRequest("http://localhost:3000/api/reverse-geocode?lat=190&lon=75.9")
    );
    expect(invalid.status).toBe(400);
  });

  it("merges Overpass, Nominatim, Photon, and BigDataCloud results and falls back cleanly", async () => {
    vi.spyOn(globalThis, "fetch")
      // 1. Nominatim
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            address: {
              neighbourhood: "Velimukku",
              town: "Kottakkal",
              state_district: "Malappuram",
            },
          }),
          { status: 200 }
        )
      )
      // 2. Photon
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            features: [
              {
                geometry: { coordinates: [76.001, 11.001] },
                properties: { name: "Changuvetty", osm_value: "locality" },
              },
            ],
          }),
          { status: 200 }
        )
      )
      // 3. Overpass
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            elements: [
              { lat: 11.0005, lon: 76.0005, tags: { name: "Kottakkal", place: "town" } },
            ],
          }),
          { status: 200 }
        )
      )
      // 4. BigDataCloud
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            locality: "Kottakkal",
            city: "Malappuram",
          }),
          { status: 200 }
        )
      );

    const res = await GET(
      new NextRequest("http://localhost:3000/api/reverse-geocode?lat=11.00&lon=76.00")
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.place).toBe("Kottakkal");
    expect(json.source).toBe("overpass");
    expect(json.options.map((o: { name: string }) => o.name)).toEqual([
      "Kottakkal",
      "Velimukku",
      "Changuvetty",
      "Malappuram",
    ]);

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }))
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }))
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ locality: "Calicut", city: "Kozhikode" }),
          { status: 200 }
        )
      );

    const fallbackRes = await GET(
      new NextRequest("http://localhost:3000/api/reverse-geocode?lat=11.25&lon=75.78")
    );
    expect(fallbackRes.status).toBe(200);
    await expect(fallbackRes.json()).resolves.toEqual({
      place: "Calicut",
      options: [
        { name: "Calicut", label: "Locality / Town" },
        { name: "Kozhikode", label: "Town / City" },
      ],
      source: "bigdatacloud",
    });
  });
});
