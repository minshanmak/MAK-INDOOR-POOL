"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Phone,
  MapPin,
  MessageCircle,
  Mail,
  Instagram,
  Youtube,
  Facebook,
} from "lucide-react";
import MakLogo from "@/components/MakLogo";
import {
  DEFAULT_FACILITY_BRANDING,
  toTelHref,
  toWhatsAppHref,
} from "@/lib/settings-validation";

export default function Footer() {
  const pathname = usePathname();
  const [branding, setBranding] = useState(DEFAULT_FACILITY_BRANDING);
  const isHiddenRoute = pathname.startsWith("/admin") || pathname === "/book";

  useEffect(() => {
    if (isHiddenRoute) return;
    fetch("/api/pool-config")
      .then((res) => res.json())
      .then((cfg) => {
        if (cfg && !cfg.error) {
          setBranding({
            poolName: cfg.poolName || DEFAULT_FACILITY_BRANDING.poolName,
            address: cfg.address || DEFAULT_FACILITY_BRANDING.address,
            contactPhone: cfg.contactPhone || DEFAULT_FACILITY_BRANDING.contactPhone,
            contactEmail: cfg.contactEmail || DEFAULT_FACILITY_BRANDING.contactEmail,
          });
        }
      })
      .catch(() => {});
  }, [isHiddenRoute]);

  // Do not render public footer on admin management pages or booking page
  if (isHiddenRoute) {
    return null;
  }

  return (
    <footer className="bg-[#061426] text-slate-300 border-t border-white/10 text-xs">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-12 lg:py-14">
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-6 sm:gap-8 lg:gap-10">
          {/* Column 1: Brand Info */}
          <div className="col-span-2 md:col-span-3 lg:col-span-1 space-y-3">
            <Link href="/" aria-label={branding.poolName} className="inline-block">
              <MakLogo size="lg" light={true} />
            </Link>
            <p className="text-slate-400 text-xs leading-relaxed max-w-xs pt-1">
              A clean, safe and family-friendly indoor pool experience.
            </p>
          </div>

          {/* Column 2: Quick Links */}
          <div className="space-y-3">
            <h4 className="text-white font-bold text-sm tracking-tight">Quick Links</h4>
            <ul className="space-y-2 text-xs">
              <li>
                <a
                  href={pathname === "/" ? "#home" : "/#home"}
                  className="hover:text-white transition-colors"
                >
                  Home
                </a>
              </li>
              <li>
                <Link href="/book" className="hover:text-white transition-colors">
                  Book Now
                </Link>
              </li>
              <li>
                <Link href="/booking-status" className="hover:text-white transition-colors text-cyan-300 font-medium">
                  Find Booking / Pass
                </Link>
              </li>
              <li>
                <a
                  href={pathname === "/" ? "#pricing" : "/#pricing"}
                  className="hover:text-white transition-colors"
                >
                  Pricing
                </a>
              </li>
              <li>
                <a
                  href={pathname === "/" ? "#gallery" : "/#gallery"}
                  className="hover:text-white transition-colors"
                >
                  Gallery
                </a>
              </li>
            </ul>
          </div>

          {/* Column 3: Information */}
          <div className="space-y-3">
            <h4 className="text-white font-bold text-sm tracking-tight">Information</h4>
            <ul className="space-y-2 text-xs">
              <li>
                <a
                  href={pathname === "/" ? "#about" : "/#about"}
                  className="hover:text-white transition-colors"
                >
                  About Us
                </a>
              </li>
              <li>
                <a
                  href={pathname === "/" ? "#policies" : "/#policies"}
                  className="hover:text-white transition-colors"
                >
                  Policies
                </a>
              </li>
              <li>
                <a
                  href={pathname === "/" ? "#faq" : "/#faq"}
                  className="hover:text-white transition-colors"
                >
                  FAQ
                </a>
              </li>
              <li>
                <a
                  href={pathname === "/" ? "#contact" : "/#contact"}
                  className="hover:text-white transition-colors"
                >
                  Contact
                </a>
              </li>
            </ul>
          </div>

          {/* Column 4: Contact Us */}
          <div className="col-span-2 sm:col-span-1 space-y-3">
            <h4 className="text-white font-bold text-sm tracking-tight">Contact Us</h4>
            <ul className="space-y-2.5 text-xs text-slate-300">
              <li className="flex items-center gap-2">
                <Phone className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <a href={toTelHref(branding.contactPhone)} className="hover:text-white transition-colors tabular-nums font-semibold">
                  {branding.contactPhone}
                </a>
              </li>
              <li className="flex items-start gap-2">
                <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                <span>{branding.address}</span>
              </li>
              {branding.contactEmail && (
                <li className="flex items-center gap-2">
                  <Mail className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <a href={`mailto:${branding.contactEmail}`} className="hover:text-white transition-colors truncate">
                    {branding.contactEmail}
                  </a>
                </li>
              )}
              <li className="flex items-center gap-2">
                <MessageCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <a
                  href={toWhatsAppHref(branding.contactPhone)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-white transition-colors"
                >
                  WhatsApp
                </a>
              </li>
            </ul>
          </div>

          {/* Column 5: Follow Us */}
          <div className="col-span-2 sm:col-span-1 space-y-3">
            <h4 className="text-white font-bold text-sm tracking-tight">Follow Us</h4>
            <div className="flex items-center gap-3 pt-1">
              <a
                href="https://instagram.com"
                target="_blank"
                rel="noopener noreferrer"
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition active:scale-95"
                aria-label="Instagram"
              >
                <Instagram className="w-4 h-4" />
              </a>
              <a
                href="https://youtube.com"
                target="_blank"
                rel="noopener noreferrer"
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition active:scale-95"
                aria-label="YouTube"
              >
                <Youtube className="w-4 h-4" />
              </a>
              <a
                href="https://facebook.com"
                target="_blank"
                rel="noopener noreferrer"
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition active:scale-95"
                aria-label="Facebook"
              >
                <Facebook className="w-4 h-4" />
              </a>
            </div>
          </div>
        </div>

        {/* Bottom Bar: Copyright & MishGa Attribution */}
        <div className="mt-10 sm:mt-12 pt-6 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-slate-400 text-center sm:text-left">
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
            <p>© {new Date().getFullYear()} {branding.poolName}. All rights reserved.</p>
            <span>•</span>
            <Link
              href="/admin/login"
              className="text-slate-400 hover:text-white transition-colors"
            >
              Staff Portal
            </Link>
          </div>
          <p>
            Developed by{" "}
            <a
              href="https://mishga.in"
              target="_blank"
              rel="noopener noreferrer"
              className="text-cyan-400 hover:underline font-bold transition-colors"
            >
              MishGa
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
