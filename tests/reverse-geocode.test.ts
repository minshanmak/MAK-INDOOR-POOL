import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  extractPlaceFromBigDataCloud,
  extractPlaceFromNominatim,
  extractPlaceOptionsFromNominatim,
} from "@/lib/reverse-geocode";
import { GET } from "@/app/api/reverse-geocode/route";

describe("Reverse Geocode API (/api/reverse-geocode)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("extracts preferred local place names and deduplicated option hierarchy cleanly", () => {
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
  });

  it("rejects missing or out-of-range coordinates with 400", async () => {
    const missing = await GET(new NextRequest("http://localhost:3000/api/reverse-geocode"));
    expect(missing.status).toBe(400);

    const invalid = await GET(
      new NextRequest("http://localhost:3000/api/reverse-geocode?lat=190&lon=75.9")
    );
    expect(invalid.status).toBe(400);
  });

  it("merges Nominatim and BigDataCloud place options and falls back if Nominatim fails", async () => {
    vi.spyOn(globalThis, "fetch")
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
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            locality: "Kottakkal",
            city: "Malappuram",
          }),
          { status: 200 }
        )
      );

    const nomRes = await GET(
      new NextRequest("http://localhost:3000/api/reverse-geocode?lat=11.00&lon=76.00")
    );
    expect(nomRes.status).toBe(200);
    await expect(nomRes.json()).resolves.toEqual({
      place: "Kottakkal",
      options: [
        { name: "Velimukku", label: "Locality" },
        { name: "Kottakkal", label: "Town / City" },
        { name: "Malappuram", label: "District" },
      ],
      source: "nominatim",
    });

    vi.spyOn(globalThis, "fetch")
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
