"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  Edit3,
  KeyRound,
  PackageCheck,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import {
  AddonCatalogItemDTO,
  AddonCategory,
  getAddonStockStatus,
  normalizeAddonImageUrl,
  POOL_ADDON_PRESETS,
} from "@/lib/addon-presets";
import { AddonItemThumbnail, AddonPhotoField } from "@/components/admin/AddonItemPhoto";

interface AddonCatalogManagerProps {
  addonCatalog: AddonCatalogItemDTO[];
  onReload: () => Promise<void>;
  onFeedback: (fb: { type: "success" | "error"; msg: string } | null) => void;
}

const EMPTY_FORM = {
  name: "",
  sku: "",
  category: "RENTAL" as AddonCategory,
  imageUrl: "",
  unitPrice: 80,
  depositAmount: 0,
  trackLocker: false,
  trackStock: false,
  stockQty: 20,
  lowStockThreshold: 5,
  sortOrder: 50,
};

export default function AddonCatalogManager({
  addonCatalog,
  onReload,
  onFeedback,
}: AddonCatalogManagerProps) {
  const [newAddon, setNewAddon] = useState({ ...EMPTY_FORM });
  const [saving, setSaving] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [filterTab, setFilterTab] = useState<"ALL" | "SALE" | "RENTAL" | "DEPOSIT" | "LOW_STOCK">(
    "ALL"
  );

  // Inline Edit & Delete Confirm State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ ...EMPTY_FORM });
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const stats = useMemo(() => {
    const active = addonCatalog.filter((a) => a.isActive).length;
    let lowStock = 0;
    let outOfStock = 0;
    for (const item of addonCatalog) {
      if (!item.isActive) continue;
      const st = getAddonStockStatus(item);
      if (st === "LOW") lowStock++;
      if (st === "OUT") outOfStock++;
    }
    return {
      total: addonCatalog.length,
      active,
      lowStock,
      outOfStock,
      alerts: lowStock + outOfStock,
    };
  }, [addonCatalog]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return addonCatalog.filter((item) => {
      if (filterTab === "LOW_STOCK") {
        const st = getAddonStockStatus(item);
        if (st !== "LOW" && st !== "OUT") return false;
      } else if (filterTab !== "ALL" && item.category !== filterTab) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.sku || "").toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [addonCatalog, filterTab, searchQuery]);

  const existingNamesSet = useMemo(
    () => new Set(addonCatalog.map((a) => a.name.trim().toLowerCase())),
    [addonCatalog]
  );

  const handleCreate = async (override?: Partial<typeof EMPTY_FORM> & { name: string }) => {
    const source = override ? { ...EMPTY_FORM, ...override } : newAddon;
    if (!source.name.trim()) {
      onFeedback({ type: "error", msg: "Enter an item name before adding to catalog." });
      return;
    }
    const imgCheck = normalizeAddonImageUrl(source.imageUrl);
    if (!imgCheck.valid) {
      onFeedback({ type: "error", msg: imgCheck.error || "Invalid item photo." });
      return;
    }
    setSaving(true);
    onFeedback(null);
    try {
      const res = await fetch("/api/admin/addons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CREATE_ITEM",
          ...source,
          imageUrl: imgCheck.value,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to add item");
      if (!override) setNewAddon({ ...EMPTY_FORM });
      await onReload();
      onFeedback({ type: "success", msg: `Added '${json.item.name}' to counter catalog.` });
    } catch (err: any) {
      onFeedback({ type: "error", msg: err.message || "Failed to save add-on." });
    } finally {
      setSaving(false);
    }
  };

  const handleStartEdit = (item: AddonCatalogItemDTO) => {
    setEditingId(item.id);
    setConfirmDeleteId(null);
    setEditForm({
      name: item.name,
      sku: item.sku || "",
      category: item.category,
      imageUrl: item.imageUrl || "",
      unitPrice: item.unitPrice,
      depositAmount: item.depositAmount,
      trackLocker: Boolean(item.trackLocker),
      trackStock: Boolean(item.trackStock),
      stockQty: Number(item.stockQty ?? 0),
      lowStockThreshold: Number(item.lowStockThreshold ?? 5),
      sortOrder: Number(item.sortOrder ?? 50),
    });
  };

  const handleSaveEdit = async (itemId: string) => {
    if (!editForm.name.trim()) {
      onFeedback({ type: "error", msg: "Item name cannot be empty." });
      return;
    }
    const imgCheck = normalizeAddonImageUrl(editForm.imageUrl);
    if (!imgCheck.valid) {
      onFeedback({ type: "error", msg: imgCheck.error || "Invalid item photo." });
      return;
    }
    setSaving(true);
    onFeedback(null);
    try {
      const res = await fetch("/api/admin/addons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_ITEM",
          itemId,
          ...editForm,
          imageUrl: imgCheck.value,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update item");
      setEditingId(null);
      await onReload();
      onFeedback({ type: "success", msg: `Updated '${json.item.name}'.` });
    } catch (err: any) {
      onFeedback({ type: "error", msg: err.message || "Failed to update add-on." });
    } finally {
      setSaving(false);
    }
  };

  const handleAdjustStock = async (itemId: string, delta: number) => {
    setSaving(true);
    onFeedback(null);
    try {
      const res = await fetch("/api/admin/addons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ADJUST_STOCK",
          itemId,
          delta,
          reason: delta > 0 ? `Restock +${delta}` : `Manual adjustment ${delta}`,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to adjust stock");
      await onReload();
    } catch (err: any) {
      onFeedback({ type: "error", msg: err.message || "Stock update failed." });
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (itemId: string) => {
    try {
      const res = await fetch("/api/admin/addons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "TOGGLE_ITEM", itemId }),
      });
      if (res.ok) await onReload();
    } catch {}
  };

  const handleDelete = async (itemId: string) => {
    setSaving(true);
    onFeedback(null);
    try {
      const res = await fetch("/api/admin/addons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "DELETE_ITEM", itemId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Cannot delete item.");
      setConfirmDeleteId(null);
      await onReload();
      onFeedback({ type: "success", msg: "Catalog item deleted." });
    } catch (err: any) {
      onFeedback({ type: "error", msg: err.message || "Failed to delete item." });
      setConfirmDeleteId(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header + Inventory Summary */}
      <div className="border-b border-slate-100 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold text-base text-slate-900">
            Counter Add-ons &amp; Inventory
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Manage rental items, retail products, locker deposits, and stock alerts for Counter POS.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs flex-wrap">
          <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-medium tabular-nums">
            {stats.active} of {stats.total} active
          </span>
          {stats.lowStock > 0 && (
            <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-medium inline-flex items-center gap-1 tabular-nums">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
              {stats.lowStock} low stock
            </span>
          )}
          {stats.outOfStock > 0 && (
            <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-medium tabular-nums">
              {stats.outOfStock} out of stock
            </span>
          )}
        </div>
      </div>

      {/* Common Pool Shop Presets */}
      <div className="p-3.5 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-700">
            Quick templates
          </span>
          <span className="text-xs text-slate-500">
            Add common counter items or load into the form below
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {POOL_ADDON_PRESETS.map((preset) => {
            const exists = existingNamesSet.has(preset.name.toLowerCase());
            return (
              <button
                key={preset.sku}
                type="button"
                disabled={saving}
                onClick={() =>
                  exists
                    ? setNewAddon({
                        name: `${preset.name} (Copy)`,
                        sku: preset.sku,
                        category: preset.category,
                        imageUrl: "",
                        unitPrice: preset.unitPrice,
                        depositAmount: preset.depositAmount,
                        trackLocker: preset.trackLocker,
                        trackStock: preset.trackStock,
                        stockQty: preset.stockQty,
                        lowStockThreshold: preset.lowStockThreshold,
                        sortOrder: preset.sortOrder,
                      })
                    : handleCreate(preset)
                }
                className={`px-2.5 py-1 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                  exists
                    ? "bg-white border-slate-200 text-slate-500 hover:bg-slate-100"
                    : "bg-white border-slate-200 text-slate-800 hover:border-[#1D68BD] hover:text-[#1D68BD]"
                }`}
                title={
                  exists
                    ? "Already in catalog (click to duplicate template into form)"
                    : `Add ${preset.name} (₹${preset.unitPrice + preset.depositAmount})`
                }
              >
                {exists ? (
                  <Check className="w-3 h-3 text-emerald-600" />
                ) : (
                  <Plus className="w-3 h-3 text-[#1D68BD]" />
                )}
                <span>{preset.name}</span>
                <span className="text-xs text-slate-400 tabular-nums">
                  ₹{preset.unitPrice + preset.depositAmount}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Create Item Panel */}
      <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-3 text-xs">
        <div className="font-semibold text-slate-800">
          Add new item
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Item name <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              placeholder="e.g. Swimwear Rental, Locker Key"
              value={newAddon.name}
              onChange={(e) => setNewAddon({ ...newAddon, name: e.target.value })}
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl font-medium text-slate-900"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">SKU code</label>
            <input
              type="text"
              placeholder="SL-SHMP"
              value={newAddon.sku}
              onChange={(e) =>
                setNewAddon({ ...newAddon, sku: e.target.value.toUpperCase() })
              }
              className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-xl uppercase tabular-nums text-slate-900"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Category</label>
            <select
              value={newAddon.category}
              onChange={(e) =>
                setNewAddon({ ...newAddon, category: e.target.value as AddonCategory })
              }
              className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-xl font-medium text-slate-900"
            >
              <option value="RENTAL">Rental</option>
              <option value="SALE">Sale</option>
              <option value="DEPOSIT">Deposit</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Fee (₹)</label>
            <input
              type="number"
              min={0}
              value={newAddon.unitPrice}
              onChange={(e) =>
                setNewAddon({ ...newAddon, unitPrice: Math.max(0, Number(e.target.value)) })
              }
              className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-xl font-semibold tabular-nums text-slate-900"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Refundable deposit (₹)
            </label>
            <input
              type="number"
              min={0}
              value={newAddon.depositAmount}
              onChange={(e) =>
                setNewAddon({ ...newAddon, depositAmount: Math.max(0, Number(e.target.value)) })
              }
              className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-xl font-semibold tabular-nums text-slate-900"
            />
          </div>
        </div>

        {/* Item Photo (Optional) */}
        <AddonPhotoField
          name={newAddon.name}
          category={newAddon.category}
          trackLocker={newAddon.trackLocker}
          value={newAddon.imageUrl}
          onChange={(nextUrl) => setNewAddon({ ...newAddon, imageUrl: nextUrl })}
        />

        {/* Stock & Locker Options */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={newAddon.trackLocker}
                onChange={(e) =>
                  setNewAddon({ ...newAddon, trackLocker: e.target.checked })
                }
                className="w-4 h-4 rounded text-[#1D68BD]"
              />
              <span>Track locker / wristband</span>
            </label>

            <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={newAddon.trackStock}
                onChange={(e) =>
                  setNewAddon({ ...newAddon, trackStock: e.target.checked })
                }
                className="w-4 h-4 rounded text-[#1D68BD]"
              />
              <span>Track stock quantity</span>
            </label>

            {newAddon.trackStock && (
              <div className="flex items-center gap-2 bg-white px-2.5 py-1.5 rounded-xl border border-slate-200">
                <label className="text-xs font-medium text-slate-500">Opening stock</label>
                <input
                  type="number"
                  min={0}
                  value={newAddon.stockQty}
                  onChange={(e) =>
                    setNewAddon({ ...newAddon, stockQty: Math.max(0, Number(e.target.value)) })
                  }
                  className="w-16 px-2 py-0.5 border border-slate-200 rounded-lg font-semibold tabular-nums text-center"
                />
                <label className="text-xs font-medium text-slate-500 ml-1">Low alert at</label>
                <input
                  type="number"
                  min={0}
                  value={newAddon.lowStockThreshold}
                  onChange={(e) =>
                    setNewAddon({
                      ...newAddon,
                      lowStockThreshold: Math.max(0, Number(e.target.value)),
                    })
                  }
                  className="w-14 px-2 py-0.5 border border-slate-200 rounded-lg font-semibold tabular-nums text-center"
                />
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => handleCreate()}
            className="px-4 py-2 bg-[#1D68BD] hover:bg-[#155299] text-white font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 disabled:opacity-60 shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add item
          </button>
        </div>
      </div>

      {/* Search & Category Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
        <div className="relative flex-1 max-w-xs">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by item name or SKU..."
            className="w-full pl-9 pr-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto">
          {(
            [
              { id: "ALL", label: "All" },
              { id: "SALE", label: "Sales" },
              { id: "RENTAL", label: "Rentals" },
              { id: "DEPOSIT", label: "Deposits" },
              { id: "LOW_STOCK", label: `Low Stock (${stats.alerts})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterTab(tab.id)}
              className={`px-3 py-1.5 rounded-xl font-medium whitespace-nowrap text-xs border transition-colors ${
                filterTab === tab.id
                  ? "bg-slate-900 text-white border-slate-900"
                  : tab.id === "LOW_STOCK" && stats.alerts > 0
                  ? "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100"
                  : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Catalog List with Inline Edit & Restock */}
      <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden text-xs">
        {filteredItems.length === 0 ? (
          <div className="p-8 text-center text-slate-400">
            No catalog items match your filter.
          </div>
        ) : (
          filteredItems.map((item) => {
            const isEditing = editingId === item.id;
            const stockStatus = getAddonStockStatus(item);
            return (
              <div key={item.id} className="p-3.5 bg-white">
                {isEditing ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Name
                        </label>
                        <input
                          type="text"
                          value={editForm.name}
                          onChange={(e) =>
                            setEditForm({ ...editForm, name: e.target.value })
                          }
                          className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-xl font-medium"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          SKU
                        </label>
                        <input
                          type="text"
                          value={editForm.sku}
                          onChange={(e) =>
                            setEditForm({
                              ...editForm,
                              sku: e.target.value.toUpperCase(),
                            })
                          }
                          className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-xl uppercase tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Category
                        </label>
                        <select
                          value={editForm.category}
                          onChange={(e) =>
                            setEditForm({
                              ...editForm,
                              category: e.target.value as AddonCategory,
                            })
                          }
                          className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-xl font-medium"
                        >
                          <option value="RENTAL">Rental</option>
                          <option value="SALE">Sale</option>
                          <option value="DEPOSIT">Deposit</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Fee (₹)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={editForm.unitPrice}
                          onChange={(e) =>
                            setEditForm({ ...editForm, unitPrice: Math.max(0, Number(e.target.value)) })
                          }
                          className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-xl font-semibold tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Deposit (₹)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={editForm.depositAmount}
                          onChange={(e) =>
                            setEditForm({
                              ...editForm,
                              depositAmount: Math.max(0, Number(e.target.value)),
                            })
                          }
                          className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-xl font-semibold tabular-nums"
                        />
                      </div>
                    </div>

                    <AddonPhotoField
                      name={editForm.name}
                      category={editForm.category}
                      trackLocker={editForm.trackLocker}
                      value={editForm.imageUrl}
                      onChange={(nextUrl) => setEditForm({ ...editForm, imageUrl: nextUrl })}
                      compact
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="inline-flex items-center gap-1.5 font-medium text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editForm.trackLocker}
                            onChange={(e) =>
                              setEditForm({ ...editForm, trackLocker: e.target.checked })
                            }
                            className="w-4 h-4 rounded text-[#1D68BD]"
                          />
                          <span>Track locker</span>
                        </label>

                        <label className="inline-flex items-center gap-1.5 font-medium text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editForm.trackStock}
                            onChange={(e) =>
                              setEditForm({ ...editForm, trackStock: e.target.checked })
                            }
                            className="w-4 h-4 rounded text-[#1D68BD]"
                          />
                          <span>Track stock</span>
                        </label>

                        {editForm.trackStock && (
                          <div className="flex items-center gap-2 bg-slate-50 px-2.5 py-1 rounded-xl border border-slate-200">
                            <span className="text-xs font-medium text-slate-500">Stock</span>
                            <input
                              type="number"
                              min={0}
                              value={editForm.stockQty}
                              onChange={(e) =>
                                setEditForm({ ...editForm, stockQty: Math.max(0, Number(e.target.value)) })
                              }
                              className="w-16 px-1.5 py-0.5 bg-white border border-slate-300 rounded-lg font-semibold tabular-nums text-center"
                            />
                            <span className="text-xs font-medium text-slate-500">Alert at</span>
                            <input
                              type="number"
                              min={0}
                              value={editForm.lowStockThreshold}
                              onChange={(e) =>
                                setEditForm({
                                  ...editForm,
                                  lowStockThreshold: Math.max(0, Number(e.target.value)),
                                })
                              }
                              className="w-14 px-1.5 py-0.5 bg-white border border-slate-300 rounded-lg font-semibold tabular-nums text-center"
                            />
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="px-3 py-1.5 border border-slate-200 rounded-xl font-medium text-slate-600 hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleSaveEdit(item.id)}
                          className="px-3 py-1.5 bg-[#1D68BD] text-white rounded-xl font-semibold"
                        >
                          Save item
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <AddonItemThumbnail
                        name={item.name}
                        imageUrl={item.imageUrl}
                        category={item.category}
                        trackLocker={item.trackLocker}
                        size="md"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-slate-900 text-sm">{item.name}</span>
                        {item.sku && (
                          <span className="px-1.5 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-600 tabular-nums uppercase">
                            {item.sku}
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-md text-xs font-semibold ${
                            item.category === "SALE"
                              ? "bg-emerald-50 text-emerald-700"
                              : item.category === "RENTAL"
                              ? "bg-indigo-50 text-indigo-700"
                              : "bg-amber-50 text-amber-800"
                          }`}
                        >
                          {item.category}
                        </span>
                        {item.trackLocker && (
                          <span className="px-2 py-0.5 rounded-md text-xs font-medium bg-sky-50 text-sky-700 border border-sky-200 inline-flex items-center gap-1">
                            <KeyRound className="w-3 h-3" />
                            Locker
                          </span>
                        )}

                        {stockStatus === "UNLIMITED" ? (
                          <span className="px-2 py-0.5 rounded-md text-xs font-medium bg-slate-50 text-slate-500 border border-slate-200">
                            Unlimited stock
                          </span>
                        ) : stockStatus === "OUT" ? (
                          <span className="px-2 py-0.5 rounded-md text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                            Out of stock (0)
                          </span>
                        ) : stockStatus === "LOW" ? (
                          <span className="px-2 py-0.5 rounded-md text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 inline-flex items-center gap-1 tabular-nums">
                            <AlertTriangle className="w-3 h-3" />
                            Low stock: {item.stockQty} left (threshold {item.lowStockThreshold})
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1 tabular-nums">
                            <PackageCheck className="w-3 h-3" />
                            In stock: {item.stockQty}
                          </span>
                        )}
                      </div>

                      <div className="text-xs text-slate-500 mt-1 tabular-nums">
                        Fee: ₹{item.unitPrice}, Refundable deposit: ₹{item.depositAmount}
                        {item.depositAmount > 0 && `, Total collected: ₹${item.unitPrice + item.depositAmount}`}
                      </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {/* Quick Restock Controls */}
                      {item.trackStock && (
                        <div className="inline-flex items-center border border-slate-200 rounded-xl overflow-hidden bg-slate-50 text-xs font-semibold tabular-nums mr-1">
                          <button
                            type="button"
                            disabled={saving || item.stockQty <= 0}
                            onClick={() => handleAdjustStock(item.id, -1)}
                            className="px-2 py-1 hover:bg-slate-200 text-slate-700 disabled:opacity-40"
                            title="Deduct 1 unit"
                          >
                            -1
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleAdjustStock(item.id, 5)}
                            className="px-2 py-1 border-l border-slate-200 hover:bg-emerald-50 text-emerald-700"
                            title="Restock 5 units"
                          >
                            +5
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleAdjustStock(item.id, 10)}
                            className="px-2 py-1 border-l border-slate-200 hover:bg-emerald-50 text-emerald-700"
                            title="Restock 10 units"
                          >
                            +10
                          </button>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => handleStartEdit(item)}
                        className="px-2.5 py-1.5 border border-slate-200 rounded-xl font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 text-xs"
                      >
                        <Edit3 className="w-3 h-3" />
                        Edit
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggle(item.id)}
                        className={`px-2.5 py-1.5 rounded-xl font-medium text-xs border ${
                          item.isActive
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-slate-100 text-slate-500 border-slate-200"
                        }`}
                      >
                        {item.isActive ? "Active" : "Disabled"}
                      </button>

                      {confirmDeleteId === item.id ? (
                        <div className="inline-flex items-center gap-1 bg-rose-50 border border-rose-200 rounded-xl px-2 py-1 text-xs">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleDelete(item.id)}
                            className="font-semibold text-rose-700"
                          >
                            Confirm
                          </button>
                          <span className="text-slate-300">|</span>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="text-slate-500"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl"
                          title="Delete unused catalog item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
