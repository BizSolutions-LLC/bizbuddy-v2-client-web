// components/Dashboard/DashboardContent/CompanyPanel/Punchlogs&Overtimes&Leaves/CutoffSwitcher.jsx
// BB-121 Calendar review: jump between the company's cutoffs (every department) from the review
// page header — a searchable dropdown on the title, plus ◀ ▶ for the same department's
// previous / next cutoff.
// Data: GET /api/cutoff-periods (the light list the cutoff list page uses), loaded once per visit.
// Picking a cutoff opens its review page, which loads only that period's /approvals (no prefetch).
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Search, Check, Loader2, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger, PopoverAnchor } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";

const STATUS_TABS = [
  { id: "all", label: "All" },
  { id: "open", label: "Open" },
  { id: "locked", label: "Locked" },
  { id: "processed", label: "Processed" },
];
const STATUS_DOT = { open: "bg-green-600", locked: "bg-amber-500", processed: "bg-blue-500" };

const ymd = (v) => String(v || "").slice(0, 10);
const utcNoon = (iso) => { const [y, m, d] = ymd(iso).split("-").map(Number); return new Date(Date.UTC(y, m - 1, d, 12)); };
const fmtDay = (iso, withYear) =>
  utcNoon(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });
/** "Nov 1 – Nov 16, 2026" (start year shown too when the period crosses a year) */
const fmtRangeShort = (p) => {
  const crossYear = ymd(p.periodStart).slice(0, 4) !== ymd(p.periodEnd).slice(0, 4);
  return `${fmtDay(p.periodStart, crossYear)} – ${fmtDay(p.periodEnd, true)}`;
};
const todayYmd = () => new Date().toLocaleDateString("en-CA");

/** "nov 5", "11/5", "2026-11-05" → "YYYY-MM-DD" candidates for the years around a period */
const dateCandidates = (q, years) => {
  const out = [];
  if (/^\d{4}-\d{2}-\d{2}$/.test(q)) return [q];
  years.forEach((y) => {
    const d = new Date(`${q} ${y}`);
    if (!Number.isNaN(d.getTime()) && /\d/.test(q)) {
      out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
    }
  });
  return out;
};

/**
 * Search used by the switcher and the cutoff list: department name, the range text, or a date
 * ("Nov 5", "11/5", "2026-11-05") that falls inside the period.
 */
export function cutoffMatchesQuery(p, query, deptName) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return true;
  const label = `${fmtRangeShort(p)} ${fmtDay(p.periodStart, true)} ${fmtDay(p.periodEnd, true)}`.toLowerCase();
  if (String(deptName || "").toLowerCase().includes(q) || label.includes(q)) return true;
  const years = [...new Set([ymd(p.periodStart).slice(0, 4), ymd(p.periodEnd).slice(0, 4)])];
  return dateCandidates(q, years).some((d) => d >= ymd(p.periodStart) && d <= ymd(p.periodEnd));
}

export default function CutoffSwitcher({ token, currentId, current, getDepartmentName, onNavigate, title }) {
  const [periods, setPeriods] = useState(null); // null = not loaded
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [tab, setTab] = useState("all");
  const [active, setActive] = useState(0);
  const listRef = useRef(null);

  // Loaded once per visit: the ◀ ▶ arrows need it too, and it's the light list call.
  useEffect(() => {
    if (!token || periods || loading) return;
    setLoading(true);
    fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/cutoff-periods`, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => (res.ok ? res.json() : { data: [] }))
      .then((data) => setPeriods(data.data || []))
      .catch(() => setPeriods([]))
      .finally(() => setLoading(false));
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  // Started periods only, like the cutoff list (future ones are hidden there too)
  const started = useMemo(() => {
    const t = todayYmd();
    return (periods || []).filter((p) => ymd(p.periodStart) <= t || p.id === currentId);
  }, [periods, currentId]);

  // ◀ ▶ — same department, by start date
  const { prev, next } = useMemo(() => {
    if (!current) return { prev: null, next: null };
    const same = started
      .filter((p) => (p.departmentId || null) === (current.departmentId || null))
      .sort((a, b) => ymd(a.periodStart).localeCompare(ymd(b.periodStart)));
    const i = same.findIndex((p) => p.id === currentId);
    return { prev: i > 0 ? same[i - 1] : null, next: i >= 0 && i < same.length - 1 ? same[i + 1] : null };
  }, [started, current, currentId]);

  // Filtered + grouped by department (current department first), newest first
  const groups = useMemo(() => {
    const filtered = started.filter((p) => {
      if (tab !== "all" && p.status !== tab) return false;
      return cutoffMatchesQuery(p, q, getDepartmentName(p.departmentId));
    });
    const byDept = new Map();
    filtered.forEach((p) => {
      const k = p.departmentId || "none";
      if (!byDept.has(k)) byDept.set(k, []);
      byDept.get(k).push(p);
    });
    const curKey = current?.departmentId || "none";
    return [...byDept.entries()]
      .map(([k, list]) => ({
        key: k,
        name: getDepartmentName(k === "none" ? null : k),
        list: list.sort((a, b) => ymd(b.periodStart).localeCompare(ymd(a.periodStart))),
      }))
      .sort((a, b) => (b.key === curKey) - (a.key === curKey) || a.name.localeCompare(b.name));
  }, [started, q, tab, getDepartmentName, current]);

  const flat = useMemo(() => groups.flatMap((g) => g.list), [groups]);
  const counts = useMemo(() => {
    const c = { all: started.length, open: 0, locked: 0, processed: 0 };
    started.forEach((p) => { if (c[p.status] != null) c[p.status] += 1; });
    return c;
  }, [started]);

  useEffect(() => {
    if (!open) return;
    const i = flat.findIndex((p) => p.id === currentId);
    setActive(i >= 0 ? i : 0);
  }, [open, q, tab]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const go = (p) => {
    if (!p) return;
    setOpen(false);
    if (p.id !== currentId) onNavigate(p.id);
  };

  const onKeyDown = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(flat.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); go(flat[active]); }
  };

  const arrow = "h-8 w-8 flex-shrink-0";
  let idx = -1;

  return (
    <div className="flex items-center gap-1 min-w-0">
      <Button variant="ghost" size="icon" className={arrow} disabled={!prev} onClick={() => go(prev)}
        aria-label="Previous cutoff" title={prev ? `Previous: ${fmtRangeShort(prev)}` : "No earlier cutoff"}>
        <ChevronLeft className="w-4 h-4" />
      </Button>

      <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQ(""); }}>
        <PopoverTrigger asChild>
          <button type="button" className="group inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 -mx-0.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 min-w-0" aria-label="Switch cutoff">
            <span className="text-lg font-bold text-neutral-900 dark:text-neutral-100 leading-tight truncate">{title}</span>
            <ChevronDown className="w-4 h-4 text-neutral-500 group-hover:text-neutral-800 dark:group-hover:text-neutral-200 flex-shrink-0" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[min(92vw,380px)] p-0 overflow-hidden" onOpenAutoFocus={(e) => { e.preventDefault(); setTimeout(() => document.getElementById("cutoff-switcher-search")?.focus(), 0); }}>
          <div className="p-2.5 space-y-2 border-b border-neutral-200 dark:border-neutral-800">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-400" />
              <input
                id="cutoff-switcher-search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder="Search department or date (e.g. Nov 5)"
                aria-label="Search cutoffs"
                className="w-full h-9 pl-8 pr-2 rounded-md border border-neutral-300 bg-white text-sm outline-none focus:ring-2 focus:ring-orange-200 dark:border-neutral-700 dark:bg-neutral-900 dark:focus:ring-orange-900"
              />
            </div>
            <div className="flex gap-1 flex-wrap">
              {STATUS_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  aria-pressed={tab === t.id}
                  className={`h-7 px-2 rounded-full text-xs font-semibold border inline-flex items-center gap-1 ${
                    tab === t.id ? "bg-orange-700 border-orange-700 text-white dark:bg-orange-600 dark:border-orange-600" : "border-neutral-300 text-neutral-700 hover:border-orange-300 dark:border-neutral-700 dark:text-neutral-300"
                  }`}
                >
                  {t.label} <span className={tab === t.id ? "text-white/80" : "text-neutral-400"}>{counts[t.id]}</span>
                </button>
              ))}
            </div>
          </div>

          <div ref={listRef} className="max-h-[360px] overflow-y-auto py-1" role="listbox" aria-label="Cutoffs">
            {periods === null || loading ? (
              <p className="px-3 py-6 text-sm text-neutral-500 inline-flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading cutoffs…</p>
            ) : flat.length === 0 ? (
              <p className="px-3 py-6 text-sm text-neutral-500 text-center">No cutoff matches.</p>
            ) : groups.map((g) => (
              <div key={g.key}>
                <p className="px-3 pt-2 pb-1 text-[11px] font-bold uppercase tracking-wide text-neutral-500">{g.name}</p>
                {g.list.map((p) => {
                  idx += 1;
                  const i = idx;
                  const isCur = p.id === currentId;
                  const pending = p.approvalStats?.pending || 0;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="option"
                      aria-selected={isCur}
                      data-idx={i}
                      onMouseEnter={() => setActive(i)}
                      onClick={() => go(p)}
                      className={`w-full flex items-center gap-2 px-3 py-1.5 text-left text-sm ${
                        i === active ? "bg-orange-50 dark:bg-orange-950/30" : ""
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full flex-shrink-0 ${STATUS_DOT[p.status] || "bg-neutral-400"}`} />
                      <span className={`flex-1 truncate ${isCur ? "font-bold text-neutral-900 dark:text-neutral-100" : "text-neutral-800 dark:text-neutral-200"}`}>{fmtRangeShort(p)}</span>
                      <span className="text-xs text-neutral-500 capitalize w-16">{p.status}</span>
                      <span className={`text-xs w-20 text-right ${pending > 0 ? "text-orange-700 dark:text-orange-400 font-semibold" : "text-neutral-400"}`}>
                        {pending > 0 ? `${pending} pending` : "—"}
                      </span>
                      <span className="w-4 flex-shrink-0">{isCur && <Check className="w-4 h-4 text-orange-700 dark:text-orange-400" />}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <p className="px-3 py-1.5 border-t border-neutral-200 dark:border-neutral-800 text-[11px] text-neutral-400">↑ ↓ to move · Enter to open · Esc to close</p>
        </PopoverContent>
      </Popover>

      <Button variant="ghost" size="icon" className={arrow} disabled={!next} onClick={() => go(next)}
        aria-label="Next cutoff" title={next ? `Next: ${fmtRangeShort(next)}` : "No later cutoff"}>
        <ChevronRight className="w-4 h-4" />
      </Button>
    </div>
  );
}


/**
 * Cutoff list search box with a dropdown (combobox). Typing filters the table as before and lists
 * the matching cutoffs under the box; ▾ opens the whole company's list. Picking one opens its review.
 * periods: the started cutoffs the list page already loaded (no extra call).
 */
export function CutoffSearchBox({ periods, getDepartmentName, value, onChange, onPick, placeholder = "Search department or date (e.g. Nov 5)" }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrapRef = useRef(null);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  const groups = useMemo(() => {
    const filtered = (periods || []).filter((p) => cutoffMatchesQuery(p, value, getDepartmentName(p.departmentId)));
    const byDept = new Map();
    filtered.forEach((p) => {
      const k = p.departmentId || "none";
      if (!byDept.has(k)) byDept.set(k, []);
      byDept.get(k).push(p);
    });
    return [...byDept.entries()]
      .map(([k, list]) => ({
        key: k,
        name: getDepartmentName(k === "none" ? null : k),
        list: list.sort((a, b) => ymd(b.periodStart).localeCompare(ymd(a.periodStart))),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [periods, value, getDepartmentName]);
  const flat = useMemo(() => groups.flatMap((g) => g.list), [groups]);

  useEffect(() => { setActive(0); }, [value, open]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const pick = (p) => { if (!p) return; setOpen(false); onPick(p); };

  const onKeyDown = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); if (!open) setOpen(true); else setActive((i) => Math.min(flat.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === "Enter" && open && flat[active]) { e.preventDefault(); pick(flat[active]); }
    else if (e.key === "Escape") { setOpen(false); }
  };

  let idx = -1;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div ref={wrapRef} className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-400 pointer-events-none" />
          <input
            ref={inputRef}
            value={value}
            onChange={(e) => { onChange(e.target.value); setOpen(true); }}
            onFocus={() => { if (value) setOpen(true); }}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            role="combobox"
            aria-expanded={open}
            aria-controls="cutoff-search-list"
            aria-label="Search cutoffs"
            className="w-full h-9 pl-9 pr-16 rounded-md border border-neutral-300 bg-white text-sm outline-none focus:ring-2 focus:ring-orange-200 focus:border-orange-400 dark:border-neutral-700 dark:bg-neutral-900 dark:focus:ring-orange-900"
          />
          <span className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex items-center">
            {value && (
              <button type="button" aria-label="Clear search" onClick={() => { onChange(""); inputRef.current?.focus(); }}
                className="w-7 h-7 inline-flex items-center justify-center rounded text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <button type="button" aria-label={open ? "Close cutoff list" : "Show all cutoffs"} onClick={() => { setOpen((o) => !o); inputRef.current?.focus(); }}
              className="w-7 h-7 inline-flex items-center justify-center rounded border-l border-neutral-200 dark:border-neutral-700 text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100">
              <ChevronDown className={`w-4 h-4 transition-transform ${open ? "rotate-180" : ""}`} />
            </button>
          </span>
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="end"
        className="w-[min(92vw,380px)] p-0 overflow-hidden"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => { if (wrapRef.current?.contains(e.target)) e.preventDefault(); }}
      >
        <div ref={listRef} id="cutoff-search-list" role="listbox" aria-label="Cutoffs" className="max-h-[360px] overflow-y-auto py-1">
          {flat.length === 0 ? (
            <p className="px-3 py-6 text-sm text-neutral-500 text-center">No cutoff matches “{value}”.</p>
          ) : groups.map((g) => (
            <div key={g.key}>
              <p className="px-3 pt-2 pb-1 text-[11px] font-bold uppercase tracking-wide text-neutral-500">{g.name}</p>
              {g.list.map((p) => {
                idx += 1;
                const i = idx;
                const pending = p.approvalStats?.pending || 0;
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="option"
                    aria-selected={i === active}
                    data-idx={i}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => pick(p)}
                    className={`w-full flex items-center gap-2 px-3 py-1.5 text-left text-sm ${i === active ? "bg-orange-50 dark:bg-orange-950/30" : ""}`}
                  >
                    <span className={`w-2 h-2 rounded-full flex-shrink-0 ${STATUS_DOT[p.status] || "bg-neutral-400"}`} />
                    <span className="flex-1 truncate text-neutral-800 dark:text-neutral-200">{fmtRangeShort(p)}</span>
                    <span className="text-xs text-neutral-500 capitalize w-16">{p.status}</span>
                    <span className={`text-xs w-20 text-right ${pending > 0 ? "text-orange-700 dark:text-orange-400 font-semibold" : "text-neutral-400"}`}>
                      {pending > 0 ? `${pending} pending` : "—"}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <p className="px-3 py-1.5 border-t border-neutral-200 dark:border-neutral-800 text-[11px] text-neutral-400">
          {flat.length} cutoff{flat.length === 1 ? "" : "s"} · ↑ ↓ to move · Enter to open the review · Esc to close
        </p>
      </PopoverContent>
    </Popover>
  );
}
