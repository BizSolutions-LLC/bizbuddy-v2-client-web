// components/Dashboard/DashboardContent/CompanyPanel/Punchlogs&Overtimes&Leaves/DepartmentPicker.jsx
// BB-121 cutoff list (Calendar Type): searchable department dropdown, used instead of the chip row
// when the company has more than a few departments. Value: "all" | "none" | departmentId.
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Search, Check, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export default function DepartmentPicker({ departments, value, onChange, pending = {}, noneLabel = "No department" }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef(null);

  const totalPending = useMemo(() => Object.values(pending).reduce((s, n) => s + (Number(n) || 0), 0), [pending]);

  const options = useMemo(() => {
    const all = [
      { id: "all", name: "All departments", count: totalPending },
      ...[...departments].sort((a, b) => a.name.localeCompare(b.name)).map((d) => ({ id: d.id, name: d.name, count: pending[d.id] || 0 })),
      { id: "none", name: noneLabel, count: pending.none || 0, hint: "no department" },
    ];
    const query = q.trim().toLowerCase();
    return query ? all.filter((o) => o.id !== "all" && o.name.toLowerCase().includes(query)) : all;
  }, [departments, pending, totalPending, noneLabel, q]);

  useEffect(() => {
    if (!open) return;
    const i = options.findIndex((o) => o.id === value);
    setActive(i >= 0 ? i : 0);
  }, [open, q]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const pick = (o) => {
    if (!o) return;
    onChange(o.id);
    setOpen(false);
    setQ("");
  };

  const onKeyDown = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(options.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); pick(options[active]); }
  };

  const selected = value === "all" ? null : value === "none" ? { name: noneLabel } : departments.find((d) => d.id === value);
  const selCount = value === "all" ? totalPending : value === "none" ? pending.none || 0 : pending[value] || 0;

  return (
    <div className="inline-flex items-center gap-1">
      <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQ(""); }}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={`h-9 pl-3 pr-2 rounded-full border text-sm font-semibold inline-flex items-center gap-2 max-w-[280px] ${
              selected
                ? "border-orange-600 bg-orange-50 text-orange-800 dark:border-orange-700 dark:bg-orange-950/30 dark:text-orange-300"
                : "border-neutral-300 bg-white text-neutral-800 hover:border-orange-300 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
            }`}
            aria-label="Filter by department"
          >
            <span className="truncate">{selected ? selected.name : "All departments"}</span>
            {selCount > 0 && <span className="px-1.5 rounded-full bg-orange-100 text-orange-800 text-xs dark:bg-orange-900/40 dark:text-orange-300">{selCount}</span>}
            <ChevronDown className="w-4 h-4 text-neutral-500 flex-shrink-0" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-[min(92vw,300px)] p-0 overflow-hidden"
          onOpenAutoFocus={(e) => { e.preventDefault(); setTimeout(() => document.getElementById("dept-picker-search")?.focus(), 0); }}
        >
          <div className="p-2 border-b border-neutral-200 dark:border-neutral-800">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-400" />
              <input
                id="dept-picker-search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder="Find a department"
                aria-label="Find a department"
                className="w-full h-9 pl-8 pr-2 rounded-md border border-neutral-300 bg-white text-sm outline-none focus:ring-2 focus:ring-orange-200 dark:border-neutral-700 dark:bg-neutral-900 dark:focus:ring-orange-900"
              />
            </div>
          </div>
          <div ref={listRef} role="listbox" aria-label="Departments" className="max-h-[300px] overflow-y-auto py-1">
            {options.length === 0 ? (
              <p className="px-3 py-5 text-sm text-neutral-500 text-center">No department matches.</p>
            ) : options.map((o, i) => (
              <button
                key={o.id}
                type="button"
                role="option"
                aria-selected={value === o.id}
                data-idx={i}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(o)}
                className={`w-full flex items-center gap-2 px-3 py-1.5 text-left text-sm ${i === active ? "bg-orange-50 dark:bg-orange-950/30" : ""} ${o.id === "all" ? "border-b border-neutral-100 dark:border-neutral-800" : ""}`}
              >
                <span className="w-4 flex-shrink-0">{value === o.id && <Check className="w-4 h-4 text-orange-700 dark:text-orange-400" />}</span>
                <span className={`flex-1 truncate ${value === o.id ? "font-semibold" : ""}`}>
                  {o.name}{o.hint && <span className="text-xs text-neutral-400"> · {o.hint}</span>}
                </span>
                {o.count > 0 && <span className="text-xs font-semibold text-orange-700 dark:text-orange-400">{o.count}</span>}
              </button>
            ))}
          </div>
        </PopoverContent>
      </Popover>
      {selected && (
        <button type="button" onClick={() => onChange("all")} aria-label="Clear department filter" className="w-7 h-7 rounded-full inline-flex items-center justify-center text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-neutral-100">
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}
