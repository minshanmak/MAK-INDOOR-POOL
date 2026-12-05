"use client";

import { useState } from "react";

type RevenueDay = {
 date: string;
 dateLabel: string;
 publicRevenue: number;
 familyRevenue: number;
 total: number;
};

const rupees = (value: number) => `₹${value.toLocaleString("en-IN")}`;
const dayLabel = (date: string) => new Date(date + "T12:00:00+05:30").toLocaleDateString("en-GB", {
 day: "numeric", month: "short", timeZone: "Asia/Kolkata",
});

export default function RevenueChart({ days }: { days: RevenueDay[] }) {
 const [range, setRange] = useState(14);
 const [selected, setSelected] = useState<string | null>(null);
 const visible = days.slice(-range);
 const total = visible.reduce((sum, day) => sum + day.total, 0);
 const peak = Math.max(0, ...visible.map(day => day.total));
 const active = visible.find(day => day.date === selected);
 const unit = 10 ** Math.floor(Math.log10(peak || 1));
 const ceiling = Math.ceil(peak / unit) * unit || 1;
 return (
 <section className="overview-card revenue-panel" aria-label="Revenue overview">
 <div className="revenue-heading">
 <div>
 <h2>Revenue overview</h2>
 <strong className="revenue-total">{rupees(total)}</strong>
 </div>
 <div className="range-control" aria-label="Revenue period" role="group">
 {[7, 14].map(period => <button key={period} type="button" aria-pressed={period === range}
 onClick={() => { setRange(period); setSelected(null); }}>{period} days</button>)}
 </div>
 </div>
 {peak > 0 ? (
 <>
 <div className="revenue-plot">
 <div className="plot-axis" aria-hidden="true">
 {[ceiling, ceiling / 2, 0].map(value => <span key={value}>{rupees(value)}</span>)}
 </div>
 <div className="plot-bars" style={{gridTemplateColumns: `repeat(${visible.length}, minmax(0,1fr))`}}>
 {visible.map(day => (
 <button type="button" key={day.date} aria-pressed={selected === day.date}
 aria-label={`${day.dateLabel}, public ${rupees(day.publicRevenue)}, family ${rupees(day.familyRevenue)}`}
 onFocus={() => setSelected(day.date)} onMouseEnter={() => setSelected(day.date)} onClick={() => setSelected(day.date)}>
 <span className="bar-family" style={{height: `${day.familyRevenue / ceiling * 100}%`}} />
 <span className="bar-public" style={{height: `${day.publicRevenue / ceiling * 100}%`}} />
 </button>
 ))}
 </div>
 </div>
 <div className="plot-dates"><span>{dayLabel(visible[0].date)}</span><span>{dayLabel(visible[visible.length - 1].date)}</span></div>
 </>
 ) : <p className="revenue-empty">No revenue recorded in the last {range} days.</p>}
 <div className="plot-legend">
 <span><i className="bar-public" />Public{active && ` · ${rupees(active.publicRevenue)}`}</span>
 <span><i className="bar-family" />Family{active && ` · ${rupees(active.familyRevenue)}`}</span>
 {active && <time dateTime={active.date}>{dayLabel(active.date)}</time>}
 </div>
 </section>
 );
}
