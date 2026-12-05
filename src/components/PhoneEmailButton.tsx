"use client";

import React, { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";

declare global {
  interface Window {
    phoneEmailListener?: ((userObj: { user_json_url?: string }) => void) | null;
  }
}

export interface PhoneEmailVerifiedResult {
  phone: string;
  otpProofToken?: string;
  bookings?: any[];
}

interface PhoneEmailButtonProps {
  purpose: "NEW_BOOKING" | "LOOKUP";
  phoneNumber?: string;
  hiddenTrigger?: boolean;
  onVerified: (result: PhoneEmailVerifiedResult) => void;
  onError?: (message: string) => void;
}

export const PHONE_EMAIL_CLIENT_ID = (
  process.env.NEXT_PUBLIC_PHONE_EMAIL_CLIENT_ID || ""
).trim();

/**
 * Opens the Phone.Email OTP verification popup synchronously inside a user click gesture,
 * pre-filling the 10-digit phone number so the customer never enters it twice.
 */
export function openPhoneEmailPopup(phone10?: string): boolean {
  const clean10 = (phone10 || "").replace(/\D/g, "").slice(-10);
  if (!PHONE_EMAIL_CLIENT_ID || clean10.length !== 10) return false;

  const peInput = document.querySelector(".pe_phone_number") as HTMLInputElement | null;
  if (peInput) {
    peInput.value = clean10;
  }

  const top = Math.max(0, (window.screen.height - 600) / 2);
  const left = Math.max(0, (window.screen.width - 500) / 2);
  const popupUrl =
    `https://auth.phone.email/log-in?client_id=${encodeURIComponent(PHONE_EMAIL_CLIENT_ID)}` +
    `&auth_type=8&origin=${encodeURIComponent(window.location.href)}` +
    `&user_phone_no=${encodeURIComponent(clean10)}`;

  const win = window.open(
    popupUrl,
    "peLoginWindow",
    `toolbar=0,scrollbars=0,location=0,statusbar=0,menubar=0,resizable=0,width=500,height=560,top=${top},left=${left}`
  );
  return Boolean(win);
}

/**
 * Integrates Phone.Email's Sign in with Phone SDK (`sign_in_button_v1.js`)
 * and verifies `user_json_url` server-side at `/api/bookings/verify-otp`.
 */
export default function PhoneEmailButton({
  purpose,
  phoneNumber = "",
  hiddenTrigger = false,
  onVerified,
  onError,
}: PhoneEmailButtonProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [verifying, setVerifying] = useState(false);

  const onVerifiedRef = useRef(onVerified);
  const onErrorRef = useRef(onError);
  onVerifiedRef.current = onVerified;
  onErrorRef.current = onError;

  const clean10 = phoneNumber.replace(/\D/g, "").slice(-10);

  useEffect(() => {
    if (!PHONE_EMAIL_CLIENT_ID || !containerRef.current) return;

    window.phoneEmailListener = async (userObj) => {
      const userJsonUrl = userObj?.user_json_url;
      if (!userJsonUrl) {
        onErrorRef.current?.("Verification did not return a valid token URL. Please try again.");
        return;
      }

      setVerifying(true);
      try {
        const res = await fetch("/api/bookings/verify-otp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userJsonUrl, purpose }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to verify phone number.");
        }
        onVerifiedRef.current({
          phone: data.phone,
          otpProofToken: data.otpProofToken,
          bookings: data.bookings,
        });
      } catch (err: any) {
        onErrorRef.current?.(err?.message || "Failed to verify phone number.");
      } finally {
        setVerifying(false);
      }
    };

    // Keep the Phone.Email SDK script loaded once per page to avoid duplicate window message listeners
    if (!document.getElementById("phone-email-sdk")) {
      const script = document.createElement("script");
      script.id = "phone-email-sdk";
      script.src = "https://www.phone.email/sign_in_button_v1.js";
      script.async = true;
      containerRef.current.appendChild(script);
    }

    return () => {
      window.phoneEmailListener = null;
    };
  }, [purpose]);

  if (!PHONE_EMAIL_CLIENT_ID) {
    return null;
  }

  return (
    <div ref={containerRef} className={hiddenTrigger ? undefined : "w-full flex flex-col items-stretch"}>
      <input
        type="hidden"
        className="pe_phone_number"
        value={clean10}
        readOnly
      />
      {verifying && (
        <div className="mt-1.5 py-2 px-3 rounded-xl border border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-600 flex items-center gap-2">
          <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#1D68BD]" />
          <span>Confirming verified number...</span>
        </div>
      )}
      <div
        style={hiddenTrigger ? { display: "none" } : undefined}
        aria-hidden={hiddenTrigger || undefined}
      >
        <div
          className="pe_signin_button"
          data-client-id={PHONE_EMAIL_CLIENT_ID}
        />
      </div>
    </div>
  );
}
