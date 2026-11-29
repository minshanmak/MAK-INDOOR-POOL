"use client";

import React from "react";
import { Clock } from "lucide-react";
import { formatSlotTime, getPoolTime } from "@/lib/timezone";

interface TimelineBooking {
  id: string;
  type: "PUBLIC" | "FAMILY";
  startTime: string; // "10:00"
  endTime: string;   // "12:00"
  guestCount: number;
  customerName?: string;
  status: string;
}

interface CounterTimelineProps {
  bookings: TimelineBooking[];
  currentTimeStr?: string; // "HH:mm" in IST
  bufferMinutes?: number;
  openHour?: number;
  publicEndHour?: number;
  closeHour?: number;
}

function formatHourShort(h: number): string {
  const period = h >= 12 ? "PM" : "AM";
  const displayH = h % 12 === 0 ? 12 : h % 12;
  return `${displayH}:00 ${period}`;
}

export default function CounterTimeline({
  bookings = [],
  currentTimeStr,
  bufferMinutes = 15,
  openHour = 9,
  publicEndHour = 16,
  closeHour = 23,
}: CounterTimelineProps) {
  const dayStartMinutes = openHour * 60;
  const publicEndMinutes = Math.max(dayStartMinutes + 60, publicEndHour * 60);
  const dayEndMinutes = Math.max(publicEndMinutes + 60, closeHour * 60);
  const totalMinutes = dayEndMinutes - dayStartMinutes;

  const parseTimeToMinutes = (timeStr: string): number => {
    if (!timeStr) return 0;
    const [h, m] = timeStr.split(":").map(Number);
    return (h || 0) * 60 + (m || 0);
  };

  // Use server IST currentTimeStr or compute current IST HH:mm directly
  const resolvedNowStr = currentTimeStr || getPoolTime();
  const nowMinutes = parseTimeToMinutes(resolvedNowStr);
  const clampedNow = Math.max(dayStartMinutes, Math.min(dayEndMinutes, nowMinutes));
  const nowMinuteOffset = ((clampedNow - dayStartMinutes) / totalMinutes) * 100;

  const publicWindowWidthPct = Math.min(
    100,
    Math.max(0, ((publicEndMinutes - dayStartMinutes) / totalMinutes) * 100)
  );
  const privateWindowWidthPct = Math.max(0, 100 - publicWindowWidthPct);
  const preTurnoverStartM = publicEndMinutes - bufferMinutes;
  const preTurnoverLeftPct = Math.max(
    0,
    ((preTurnoverStartM - dayStartMinutes) / totalMinutes) * 100
  );
  const bufferWidthPct = (bufferMinutes / totalMinutes) * 100;

  // Filter public vs private bookings
  const publicBookings = bookings.filter((b) => b.type === "PUBLIC");
  const privateBookings = bookings.filter((b) => b.type === "FAMILY");

  // Hourly markers from openHour to closeHour
  const hours = Array.from(
    { length: Math.max(2, closeHour - openHour + 1) },
    (_, i) => openHour + i
  );
  const publicWindowLabel = `${formatHourShort(openHour)} – ${formatHourShort(publicEndHour)}`;
  const privateWindowLabel = `${formatHourShort(publicEndHour)} – ${formatHourShort(closeHour)}`;

  return (
    <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/80 shadow-sm space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-sky-50 text-[#0284C7] flex items-center justify-center shrink-0">
            <Clock className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 tracking-tight">
              Day Schedule &amp; Turnover Timeline
            </h3>
            <p className="text-[11px] text-slate-500 font-medium">
              Dual-lane: Public {publicWindowLabel} • Private {privateWindowLabel} ({bufferMinutes}m buffer)
            </p>
          </div>
        </div>

        {/* Legend */}
        <div className="flex items-center gap-3 text-[10px] font-bold text-slate-600">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#0284C7]" />
            <span>Public</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#7E22CE]" />
            <span>Private Family</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm border border-dashed border-amber-500 bg-amber-50/80" />
            <span>{bufferMinutes}m Turnover</span>
          </span>
        </div>
      </div>

      {/* Desktop & Tablet: Dual Horizontal Lanes */}
      <div className="hidden sm:block relative pt-6 pb-2 overflow-x-auto">
        <div className="min-w-[650px] relative">
          {/* Hour Labels */}
          <div className="flex justify-between text-[10px] font-mono font-bold text-slate-400 mb-2 px-1">
            {hours.map((h) => {
              const displayH = h % 12 === 0 ? 12 : h % 12;
              const ampm = h >= 12 ? "PM" : "AM";
              return (
                <span key={h} className="text-center w-8">
                  {displayH}{ampm}
                </span>
              );
            })}
          </div>

          {/* Lane 1: Public Swimming Lane */}
          <div className="space-y-1 mb-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-sky-800 flex items-center gap-1">
              <span>Public Lane ({publicWindowLabel})</span>
            </div>
            <div className="relative h-11 bg-slate-100/80 rounded-2xl overflow-hidden border border-slate-200/60">
              <div
                className="absolute left-0 top-0 bottom-0 bg-sky-50/70 border-r-2 border-sky-300"
                style={{ width: `${publicWindowWidthPct}%` }}
              />

              {/* Public Booking Blocks */}
              {publicBookings.map((b) => {
                const startM = parseTimeToMinutes(b.startTime);
                const endM = parseTimeToMinutes(b.endTime);
                const left = Math.max(0, ((startM - dayStartMinutes) / totalMinutes) * 100);
                const width = Math.max(3, ((endM - startM) / totalMinutes) * 100);

                return (
                  <div
                    key={b.id}
                    className="absolute top-1 bottom-1 rounded-xl bg-[#0284C7] text-white px-2 flex items-center justify-between text-[11px] font-bold shadow-sm truncate"
                    style={{ left: `${left}%`, width: `${width}%` }}
                    title={`${b.customerName || "Public Swimmers"} (${b.guestCount} guests)`}
                  >
                    <span className="truncate">{b.customerName || "Public"}</span>
                    <span className="font-mono text-[10px] ml-1 shrink-0">{b.guestCount}p</span>
                  </div>
                );
              })}

              {/* Daytime Exclusive Private Blocks lock Public lane visually */}
              {privateBookings
                .filter((b) => parseTimeToMinutes(b.startTime) < publicEndMinutes)
                .map((b) => {
                  const startM = parseTimeToMinutes(b.startTime);
                  const endM = Math.min(publicEndMinutes, parseTimeToMinutes(b.endTime));
                  if (endM <= startM) return null;
                  const left = Math.max(0, ((startM - dayStartMinutes) / totalMinutes) * 100);
                  const width = Math.max(3, ((endM - startM) / totalMinutes) * 100);
                  return (
                    <div
                      key={`lock-${b.id}`}
                      className="absolute top-1 bottom-1 rounded-xl border border-dashed border-purple-400 bg-purple-100/80 text-purple-800 px-2 flex items-center text-[10px] font-bold truncate"
                      style={{ left: `${left}%`, width: `${width}%` }}
                      title={`Exclusive private booking (${b.startTime}–${b.endTime})`}
                    >
                      <span className="truncate">Private Lock</span>
                    </div>
                  );
                })}
            </div>
          </div>

          {/* Lane 2: Private Family Lane + Turnover Buffers */}
          <div className="space-y-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-purple-800 flex items-center gap-1">
              <span>Private Family Lane ({privateWindowLabel} + daytime exclusive slots)</span>
            </div>
            <div className="relative h-11 bg-slate-100/80 rounded-2xl overflow-hidden border border-slate-200/60">
              <div
                className="absolute right-0 top-0 bottom-0 bg-purple-50/70 border-l-2 border-purple-300"
                style={{ width: `${privateWindowWidthPct}%` }}
              />

              {/* Pre-turnover Hatched Buffer before evening Private window */}
              {preTurnoverLeftPct >= 0 && preTurnoverLeftPct < 100 && (
                <div
                  className="absolute top-0 bottom-0 border border-dashed border-amber-400 bg-[repeating-linear-gradient(45deg,#fef3c7,#fef3c7_4px,#fffbeb_4px,#fffbeb_8px)] flex items-center justify-center text-[9px] font-bold text-amber-800"
                  style={{
                    left: `${preTurnoverLeftPct}%`,
                    width: `${bufferWidthPct}%`,
                  }}
                  title={`${bufferMinutes}m Filter & Clean Turnover before evening private hours`}
                >
                  <span className="sr-only">Turnover</span>
                </div>
              )}

              {/* Private Booking Blocks & Inter-session Buffers */}
              {privateBookings.map((b) => {
                const startM = parseTimeToMinutes(b.startTime);
                const endM = parseTimeToMinutes(b.endTime);
                const left = Math.max(0, ((startM - dayStartMinutes) / totalMinutes) * 100);
                const width = Math.max(3, ((endM - startM) / totalMinutes) * 100);
                const bufferLeft = left + width;

                return (
                  <React.Fragment key={b.id}>
                    <div
                      className="absolute top-1 bottom-1 rounded-xl bg-[#7E22CE] text-white px-2 flex items-center justify-between text-[11px] font-bold shadow-sm truncate z-10"
                      style={{ left: `${left}%`, width: `${width}%` }}
                      title={`${b.customerName || "Family Session"} (${b.guestCount} guests)`}
                    >
                      <span className="truncate">{b.customerName || "Private Family"}</span>
                      <span className="font-mono text-[10px] ml-1 shrink-0">{b.guestCount}p</span>
                    </div>

                    {/* Hatched Buffer Zone */}
                    {bufferLeft + bufferWidthPct <= 100 && (
                      <div
                        className="absolute top-1 bottom-1 rounded-lg border border-dashed border-amber-400 bg-[repeating-linear-gradient(45deg,#fef3c7,#fef3c7_4px,#fffbeb_4px,#fffbeb_8px)] z-0 flex items-center justify-center text-[8px] font-bold text-amber-800"
                        style={{ left: `${bufferLeft}%`, width: `${bufferWidthPct}%` }}
                        title={`${bufferMinutes}m Filter & Clean Buffer`}
                      />
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          </div>

          {/* Real-time Vertical "Now" Indicator Line (IST) */}
          <div
            className="absolute top-5 bottom-0 w-0.5 bg-rose-500 z-20 pointer-events-none transition-all duration-500"
            style={{ left: `${nowMinuteOffset}%` }}
            title={`Current IST: ${resolvedNowStr}`}
          >
            <div className="w-2.5 h-2.5 rounded-full bg-rose-500 -ml-1 -mt-1 shadow-sm" />
          </div>
        </div>
      </div>

      {/* Mobile: Sequential Grouped List ("Public Today" & "Private Today") */}
      <div className="sm:hidden space-y-4 pt-1">
        <div className="space-y-2">
          <span className="text-xs font-bold text-sky-800 uppercase tracking-wide block">
            Public Sessions Today ({publicWindowLabel})
          </span>
          {publicBookings.length === 0 ? (
            <p className="text-xs text-slate-400 italic">No public bookings scheduled.</p>
          ) : (
            publicBookings.map((b) => (
              <div
                key={b.id}
                className="p-3 rounded-2xl bg-sky-50 border border-sky-100 flex items-center justify-between text-xs"
              >
                <div>
                  <span className="font-bold text-slate-900 block">{b.customerName || "Public Swimmers"}</span>
                  <span className="text-slate-500 font-mono text-[11px]">
                    {formatSlotTime(b.startTime)} – {formatSlotTime(b.endTime)}
                  </span>
                </div>
                <span className="font-mono font-bold text-[#0284C7] bg-white px-2 py-0.5 rounded-full">
                  {b.guestCount} Guests
                </span>
              </div>
            ))
          )}
        </div>

        <div className="space-y-2">
          <span className="text-xs font-bold text-purple-800 uppercase tracking-wide block">
            Private Family Sessions Today ({privateWindowLabel})
          </span>
          {privateBookings.length === 0 ? (
            <p className="text-xs text-slate-400 italic">No family sessions scheduled.</p>
          ) : (
            privateBookings.map((b) => (
              <div
                key={b.id}
                className="p-3 rounded-2xl bg-purple-50 border border-purple-100 flex items-center justify-between text-xs"
              >
                <div>
                  <span className="font-bold text-slate-900 block">{b.customerName || "Family Session"}</span>
                  <span className="text-slate-500 font-mono text-[11px]">
                    {formatSlotTime(b.startTime)} – {formatSlotTime(b.endTime)}
                  </span>
                </div>
                <span className="font-mono font-bold text-purple-700 bg-white px-2 py-0.5 rounded-full">
                  {b.guestCount} Guests
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

