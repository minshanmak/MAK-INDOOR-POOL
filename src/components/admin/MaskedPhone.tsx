"use client";

import React, { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { maskPhoneNumber } from "@/lib/phone";

interface MaskedPhoneProps {
  phone?: string | null;
  entityType?: "CUSTOMER" | "BOOKING" | "PAYMENT" | "MEMBER_PASS";
  entityId?: string | null;
  className?: string;
}

export default function MaskedPhone({
  phone,
  entityType = "CUSTOMER",
  entityId,
  className = "",
}: MaskedPhoneProps) {
  const [revealed, setRevealed] = useState(false);
  const [revealedValue, setRevealedValue] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (!phone || phone === "N/A") {
    return <span className="text-slate-400">—</span>;
  }

  const handleToggle = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (revealed) {
      setRevealed(false);
      return;
    }
    if (revealedValue) {
      setRevealed(true);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/admin/reveal-phone", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entityType,
          entityId: entityId || undefined,
          phone,
        }),
      });
      const json = await res.json().catch(() => ({}));
      setRevealedValue(json?.phone || phone);
      setRevealed(true);
    } catch {
      setRevealedValue(phone);
      setRevealed(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <span className={`inline-flex items-center gap-1.5 tabular-nums ${className}`}>
      <span>{revealed ? revealedValue || phone : maskPhoneNumber(phone)}</span>
      <button
        type="button"
        onClick={handleToggle}
        disabled={loading}
        title={revealed ? "Hide phone number" : "Reveal phone number (audit-logged)"}
        aria-label={revealed ? "Hide phone number" : "Reveal phone number"}
        className="p-1 rounded-md text-slate-400 hover:text-[#245bcb] hover:bg-sky-50 transition disabled:opacity-50"
      >
        {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
      </button>
    </span>
  );
}
