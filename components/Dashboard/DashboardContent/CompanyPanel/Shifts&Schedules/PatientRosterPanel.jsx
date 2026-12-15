"use client";

// BB-173: "Available employees", the side panel of the Patient Roster's edit mode.
// GET /api/usershifts/patient-roster/available?shiftId&date[&startTime&endTime] for the selected cell.
// The groups, reasons and order come from the server (free first, knows the patient first, fewest
// hours). It doesn't know about unsaved changes, so people already placed in the draft at an
// overlapping time are marked here.

import { useEffect, useMemo, useState } from "react";
import { useDraggable } from "@dnd-kit/core";
import { format, parseISO } from "date-fns";
import { ChevronDown, ChevronRight, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { cellsOverlap } from "./patientRosterDraft";

const num = (n) => String(Number(Number(n || 0).toFixed(2)));

function EmployeeItem({ e, note, disabled, draggable, onPick }) {
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: `emp:${e.userId}`,
    data: { type: "employee", person: e },
    disabled: disabled || !draggable,
  });
  const over = e.group === "check";
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...listeners}
      disabled={disabled}
      onClick={() => onPick(e)}
      className={cn(
        "w-full rounded-md border bg-card px-2.5 py-1.5 text-left text-xs touch-manipulation select-none transition-colors",
        "focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        disabled ? "cursor-not-allowed opacity-60" : "hover:border-orange-300",
        !disabled && draggable && "cursor-grab",
        isDragging && "opacity-40"
      )}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-medium">{e.name}</span>
        <span className={cn("whitespace-nowrap", over ? "font-semibold text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
          {num(e.weekHours)}h{e.weekHoursAfter !== e.weekHours && ` → ${num(e.weekHoursAfter)}h`}
        </span>
      </span>
      <span className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
        {e.department?.name && <span>{e.department.name}</span>}
        {e.knowsPatient && <span className="rounded border px-1 text-[10px] font-medium">Knows patient</span>}
      </span>
      {note
        ? <span className="block font-medium text-orange-700 dark:text-orange-300">{note}</span>
        : (e.reasons || []).map((r) => <span key={r.code} className="block text-muted-foreground">{r.text}</span>)}
    </button>
  );
}

export default function PatientRosterPanel({ cell, changes, token, API_URL, version, draggable, busy, onPick, onEnded, className }) {
  const [state, setState] = useState({ loading: false, data: null, error: null });
  const [search, setSearch] = useState("");
  const [showUnavailable, setShowUnavailable] = useState(false);
  const [retry, setRetry] = useState(0);
  const cellId = cell?.cellId;

  useEffect(() => { setSearch(""); setShowUnavailable(false); }, [cellId]);

  useEffect(() => {
    if (!cell || !token) { setState({ loading: false, data: null, error: null }); return; }
    const ctrl = new AbortController();
    setState({ loading: true, data: null, error: null });
    const qs = new URLSearchParams({ shiftId: cell.shiftId, date: cell.date });
    if (cell.custom) { qs.set("startTime", cell.startTime); qs.set("endTime", cell.endTime); }
    (async () => {
      try {
        const r = await fetch(`${API_URL}/api/usershifts/patient-roster/available?${qs}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: ctrl.signal,
        });
        const j = await r.json().catch(() => ({}));
        if (ctrl.signal.aborted) return;
        if (!r.ok) { setState({ loading: false, data: null, error: j.message || "Couldn't load the employees." }); return; }
        setState({ loading: false, data: j.data || null, error: null });
        if (j.data?.slot?.locked) onEnded(cell.cellId);
      } catch {
        if (!ctrl.signal.aborted) setState({ loading: false, data: null, error: "Network error loading the employees." });
      }
    })();
    return () => ctrl.abort();
  }, [cellId, token, API_URL, version, retry]); // eslint-disable-line react-hooks/exhaustive-deps

  const { loading, data, error } = state;
  const locked = Boolean(data?.slot?.locked || cell?.lockedText);

  // Placed in this draft at an overlapping time
  const placed = useMemo(
    () => new Set(cell ? changes.filter((c) => c.to && cellsOverlap(c.to, cell)).map((c) => c.userId) : []),
    [changes, cell]
  );

  const q = search.trim().toLowerCase();
  const all = data?.employees || [];
  const shown = q ? all.filter((e) => `${e.name} ${e.department?.name || ""}`.toLowerCase().includes(q)) : all;
  const inGroup = (g) => shown.filter((e) => e.group === g);
  const free = inGroup("free");
  const check = inGroup("check");
  const unavailable = inGroup("unavailable");
  const openUnavailable = showUnavailable || Boolean(q);

  const item = (e) => (
    <EmployeeItem
      key={e.userId}
      e={e}
      note={placed.has(e.userId) ? "Already added in your changes" : null}
      disabled={busy || locked || e.group === "unavailable" || placed.has(e.userId)}
      draggable={draggable}
      onPick={onPick}
    />
  );
  const heading = "text-[11px] font-semibold uppercase tracking-wide text-muted-foreground";

  return (
    <aside className={cn("flex flex-col gap-2 rounded-md border bg-background p-3", className)} aria-label="Available employees">
      <div>
        <p className="text-sm font-semibold">Available employees</p>
        {cell ? (
          <p className="text-xs text-muted-foreground">
            {cell.patientName} · {cell.label} · {format(parseISO(cell.date), "EEE, MMM d")}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">Select a cell to see who can take that shift.</p>
        )}
      </div>

      {cell && (
        <>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search employee…" aria-label="Search employee" className="h-9 pl-8" />
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
            {loading && Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-11 w-full" />)}
            {error && (
              <div className="space-y-2 text-sm">
                <p className="text-destructive">{error}</p>
                <Button size="sm" variant="outline" onClick={() => setRetry((n) => n + 1)}>Try again</Button>
              </div>
            )}
            {data && (
              <>
                {locked && <p className="text-sm text-destructive">{cell.lockedText || "This shift is already over."}</p>}
                <div className="space-y-1.5">
                  <p className={heading}>Free ({free.length})</p>
                  {free.length ? free.map(item) : (
                    <p className="text-sm text-muted-foreground">{q ? "No match." : "No one is free for this shift."}</p>
                  )}
                </div>
                {check.length > 0 && (
                  <div className="space-y-1.5">
                    <p className={heading}>Check first ({check.length})</p>
                    {check.map(item)}
                  </div>
                )}
                {unavailable.length > 0 && (
                  <div className="space-y-1.5">
                    <button type="button" aria-expanded={openUnavailable} onClick={() => setShowUnavailable((v) => !v)} className={cn(heading, "flex items-center gap-1")}>
                      {openUnavailable ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                      Not available ({unavailable.length})
                    </button>
                    {openUnavailable && unavailable.map(item)}
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}
    </aside>
  );
}
