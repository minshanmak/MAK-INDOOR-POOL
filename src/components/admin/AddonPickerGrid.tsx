"use client";

import React, { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { AddonCatalogItemDTO, getAddonStockStatus } from "@/lib/addon-presets";
import { AddonItemThumbnail } from "@/components/admin/AddonItemPhoto";

interface AddonPickerGridProps {
  items: AddonCatalogItemDTO[];
  quantities: Record<string, number>;
  onChange: (next: Record<string, number>) => void;
  compact?: boolean;
}

export default function AddonPickerGrid({
  items,
  quantities,
  onChange,
  compact = false,
}: AddonPickerGridProps) {
  const [query, setQuery] = useState("");
  const [catFilter, setCatFilter] = useState<"ALL" | "SALE" | "RENTAL" | "DEPOSIT">("ALL");

  const visibleItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((it) => {
      if (catFilter !== "ALL" && it.category !== catFilter) return false;
      if (!q) return true;
      return it.name.toLowerCase().includes(q) || (it.sku || "").toLowerCase().includes(q);
    });
  }, [items, catFilter, query]);

  const setQty = (item: AddonCatalogItemDTO, nextQty: number) => {
    const maxAllowed = item.trackStock ? Math.max(0, item.stockQty) : 50;
    const clamped = Math.max(0, Math.min(maxAllowed, nextQty));
    onChange({ ...quantities, [item.id]: clamped });
  };

  return (
    <div className="space-y-2">
      {items.length > 4 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative flex-1 min-w-[140px]">
            <Search className="w-3 h-3 text-slate-400 absolute left-2.5 top-2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter items..."
              className="w-full pl-7 pr-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs"
            />
          </div>
          {(["ALL", "SALE", "RENTAL", "DEPOSIT"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setCatFilter(tab)}
              className={`px-2 py-1 rounded-lg text-xs font-bold border ${
                catFilter === tab
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-white text-slate-600 border-slate-200"
              }`}
            >
              {tab === "ALL" ? "All" : tab.charAt(0) + tab.slice(1).toLowerCase()}
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {visibleItems.map((item) => {
          const qty = quantities[item.id] || 0;
          const unitSum = (item.unitPrice || 0) + (item.depositAmount || 0);
          const stockStatus = getAddonStockStatus(item);
          const isOut = stockStatus === "OUT";
          const atMax = item.trackStock && qty >= item.stockQty;

          return (
            <div
              key={item.id}
              className={`${compact ? "p-2 rounded-xl" : "p-2.5 rounded-2xl"} border flex items-center justify-between gap-2 text-xs ${
                isOut
                  ? "bg-slate-100 border-slate-200 opacity-60"
                  : qty > 0
                  ? "bg-sky-50 border-sky-300"
                  : "bg-slate-50 border-slate-200"
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <AddonItemThumbnail
                  name={item.name}
                  imageUrl={item.imageUrl}
                  category={item.category}
                  trackLocker={item.trackLocker}
                  size={compact ? "sm" : "md"}
                />
                <div className="min-w-0">
                  <div className="font-bold text-slate-900 truncate">{item.name}</div>
                  <div className="flex items-center gap-1.5 flex-wrap text-xs text-slate-500">
                    <span className="tabular-nums font-bold text-slate-700">₹{unitSum}</span>
                    {item.depositAmount > 0 && <span>(+dep)</span>}
                    {item.trackStock && (
                      <span
                        className={`px-1 rounded font-bold tabular-nums ${
                          stockStatus === "OUT"
                            ? "bg-rose-100 text-rose-700"
                            : stockStatus === "LOW"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-slate-200/70 text-slate-600"
                        }`}
                      >
                        {isOut ? "OUT" : `${item.stockQty} left`}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={qty <= 0}
                  onClick={() => setQty(item, qty - 1)}
                  className="w-6 h-6 rounded-lg bg-white border border-slate-200 font-bold disabled:opacity-40"
                >
                  -
                </button>
                <span className="w-5 text-center tabular-nums font-bold">{qty}</span>
                <button
                  type="button"
                  disabled={isOut || atMax}
                  onClick={() => setQty(item, qty + 1)}
                  className="w-6 h-6 rounded-lg bg-white border border-slate-200 font-bold disabled:opacity-40"
                >
                  +
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
