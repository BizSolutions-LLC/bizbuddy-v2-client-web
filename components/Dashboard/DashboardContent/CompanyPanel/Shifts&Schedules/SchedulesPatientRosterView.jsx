"use client";

// BB-159: Schedules → Roster → Patients. The Roster turned around: one block per patient,
// one row per slot (the patient's shift template times; a split assignment with its own times
// gets its own row), one column per day, each cell = the employees on that slot that day.
// Only for companies with Patient billing on (BB-154); the server answers 403 PATIENT_BILLING_OFF
// otherwise.
// BB-173: "Edit roster" turns on editing: drag, click to add, × to remove, saved together with
// POST /api/usershifts/patient-roster/changes (all or nothing). Draft: patientRosterDraft.js,
// cells: PatientRosterCell.jsx, employees: PatientRosterPanel.jsx. Expand and Fit are for viewing too.
// Data:   GET /api/usershifts/patient-roster?from&to[&departmentId][&patientIds] (max 62 days)
// Excel:  GET /api/usershifts/patient-roster/export (same parameters)
// Leave in a cell: approved = light red, pending = light yellow; everyone on the slot on leave =
// "Needs cover" (bold red). Hours are the shift times, no lunch or break deduction (it's a
// schedule; billable hours are in the Patient Hours report).
// The date range, weeks, density and department are shared with the Employees view (Schedules.jsx).

import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { DndContext, DragOverlay, MouseSensor, TouchSensor, useSensor, useSensors } from "@dnd-kit/core";
import { addDays, format, parseISO, startOfWeek } from "date-fns";
import { ChevronLeft, ChevronRight, ChevronDown, Search, RefreshCw, FileSpreadsheet, Loader2, Maximize2, Minimize2, Moon, Pencil } from "lucide-react";
import { toast, Toaster } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import ModalPortal from "@/components/ui/modal-portal";
import { cn } from "@/lib/utils";
import { downloadServerReport } from "@/lib/reportDownload";
import { RANGES, DENSITIES, Segmented } from "./SchedulesRosterView";
import PatientRosterCell from "./PatientRosterCell"; // BB-173
import PatientRosterPanel from "./PatientRosterPanel"; // BB-173
import { cellIdOf, shortName, useRosterDraft } from "./patientRosterDraft"; // BB-173

const ALL = "all";
const num = (n) => String(Number(Number(n || 0).toFixed(2)));
const patientsWord = (n) => (n === 1 ? "1 patient" : `${n} patients`);
const slotsWord = (n) => (n === 1 ? "1 slot" : `${n} slots`);

// BB-173: "Fit" is for this view only (the Employees roster keeps its two densities)
const PATIENT_DENSITIES = [...DENSITIES, { id: "fit", label: "Fit" }];
const EXPANDED_KEY = "bizbuddy:patient-roster-expanded";
const changesWord = (n) => (n === 1 ? "1 unsaved change" : `${n} unsaved changes`);

// The cell under the pointer as the person sees it: a cell scrolled behind the sticky patient
// column or date header never takes the drop.
const cellUnderPointer = ({ pointerCoordinates: p, droppableContainers }) => {
  if (!p) return [];
  const id = document.elementFromPoint(p.x, p.y)?.closest("[data-cell]")?.dataset.cell;
  return id ? droppableContainers.filter((c) => c.id === id).map((c) => ({ id: c.id })) : [];
};

// Keeps the dragged name at the pointer, wherever the name or the employee card was grabbed
const atPointer = ({ activatorEvent, draggingNodeRect, activeNodeRect, transform }) => {
  const at = activatorEvent?.touches?.[0] || activatorEvent;
  const rect = draggingNodeRect || activeNodeRect;
  if (!at || !rect) return transform;
  return { ...transform, x: transform.x + at.clientX - rect.left + 8, y: transform.y + at.clientY - rect.top + 8 };
};

const describeChange = (c) => {
  const at = (cell) => `${cell.patientName}, ${cell.label}, ${format(parseISO(cell.date), "EEE, MMM d")}`;
  const name = c.person.name || shortName(c.person);
  if (c.action === "remove") return `Remove ${name} from ${at(c.from)}`;
  return `${c.action === "move" ? "Move" : "Add"} ${name} to ${at(c.to)}`;
};

const leaveText = (l) => (l.status === "pending" ? `${l.code} (pending)` : l.code);
const leaveTitle = (l) => `${l.name || l.code}${l.status === "pending" ? " (pending approval)" : ""}${l.paid === false ? " · unpaid" : ""}`;

const MESSAGES = {
  PATIENT_BILLING_OFF: "Patient billing is off for this company.",
  INVALID_QUERY: "These dates can't be shown (at most 62 days).",
  FORBIDDEN: "You can't view that department.",
};

export default function SchedulesPatientRosterView({ departments = [], token, API_URL, shared, onBillingOff, leaveGuardRef }) {
  const { rangeStart, setRangeStart, weeks, setWeeks, density, setDensity, departmentId, setDepartmentId } = shared;
  const [companyTimezone, setCompanyTimezone] = useState(null);
  const [search, setSearch] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [showUnscheduled, setShowUnscheduled] = useState(false);
  const [exporting, setExporting] = useState(false);
  const fit = density === "fit";
  const compact = fit || density === "compact";
  const router = useRouter();

  // ── BB-173: expand + edit mode ─────────────────────────────────────────────
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [endedCells, setEndedCells] = useState(() => new Set()); // today's slots the server says are over
  const [dragItem, setDragItem] = useState(null);
  const [saving, setSaving] = useState(false);
  const [version, setVersion] = useState(0); // a save happened → the employee list loads again
  const [pendingLeave, setPendingLeave] = useState(null); // what to do once the draft is discarded
  const [emptied, setEmptied] = useState(null); // rows this save would leave with nobody
  const [isPhone, setIsPhone] = useState(false);
  const autoExpanded = useRef(false); // opened by "Edit roster", so Done closes it again
  const prevDepartment = useRef(null); // the filter to bring back after editing
  const draft = useRosterDraft();
  const dirty = draft.changes.length > 0;

  // Company zone decides "today" and which week opens first (same as the Employees view)
  useEffect(() => {
    if (!token) return;
    fetch(`${API_URL}/api/company-settings/`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((j) => setCompanyTimezone(j.data?.timezone || j.data?.companyTimezone || "UTC"))
      .catch(() => setCompanyTimezone("UTC"));
  }, [token, API_URL]);

  const todayStr = useMemo(
    () => (companyTimezone ? new Date().toLocaleDateString("en-CA", { timeZone: companyTimezone }) : null),
    [companyTimezone]
  );
  const weekOf = (dateStr) => format(startOfWeek(parseISO(dateStr), { weekStartsOn: 0 }), "yyyy-MM-dd");

  useEffect(() => {
    if (todayStr && !rangeStart) setRangeStart(weekOf(todayStr));
  }, [todayStr, rangeStart]); // eslint-disable-line react-hooks/exhaustive-deps

  const days = useMemo(() => {
    if (!rangeStart) return [];
    const start = parseISO(rangeStart);
    return Array.from({ length: weeks * 7 }, (_, i) => {
      const d = addDays(start, i);
      return { key: format(d, "yyyy-MM-dd"), dow: format(d, "EEE"), label: format(d, "MMM d"), day: format(d, "d"), isSunday: d.getDay() === 0 };
    });
  }, [rangeStart, weeks]);

  const from = days[0]?.key;
  const to = days[days.length - 1]?.key;
  const periodWord = weeks === 1 ? "this week" : "these 2 weeks";

  // ── API: GET /api/usershifts/patient-roster ────────────────────────────────
  const requestId = useRef(0);
  // quiet = after a save: the grid stays up (and keeps its scroll) while the new one loads
  const fetchRoster = useCallback(async (quiet = false) => {
    if (!token || !from || !to) return;
    const id = ++requestId.current;
    setLoading(!quiet);
    setError(null);
    if (!quiet) setData(null); // never show another range's names under these dates
    try {
      const qs = new URLSearchParams({ from, to });
      if (departmentId !== ALL) qs.append("departmentId", departmentId);
      const r = await fetch(`${API_URL}/api/usershifts/patient-roster?${qs}`, { headers: { Authorization: `Bearer ${token}` } });
      const j = await r.json().catch(() => ({}));
      if (id !== requestId.current) return; // a newer request took over
      if (r.ok) setData(j.data || null);
      else {
        if (j.code === "PATIENT_BILLING_OFF") onBillingOff?.();
        setError(MESSAGES[j.code] || j.message || "Failed to load the patient roster");
      }
    } catch {
      if (id !== requestId.current) return;
      setError("Network error loading the patient roster");
    }
    setLoading(false);
  }, [token, API_URL, from, to, departmentId, onBillingOff]);

  useEffect(() => { fetchRoster(); }, [fetchRoster]);

  // Patient search on screen (number or name)
  const q = search.trim().toLowerCase();
  const matches = useCallback(
    (p) => !q || [p.displayName, p.label, p.patientNumber].some((s) => String(s || "").toLowerCase().includes(q)),
    [q]
  );
  const patients = useMemo(() => (data?.patients || []).filter(matches), [data, matches]);
  const unscheduled = useMemo(() => (data?.unscheduledPatients || []).filter(matches), [data, matches]);
  const totals = data?.totals;
  const dayTotals = data?.dayTotals || {};

  // Totals for what's on screen: the server's when nothing is filtered, else summed from the shown patients
  const shownTotals = useMemo(() => {
    if (!q) return totals || null;
    return patients.reduce(
      (t, p) => ({
        scheduledHours: t.scheduledHours + Number(p.totals?.scheduledHours || 0),
        leaveHours: t.leaveHours + Number(p.totals?.leaveHours || 0),
        needsCover: t.needsCover + Number(p.totals?.needsCover || 0),
      }),
      { scheduledHours: 0, leaveHours: 0, needsCover: 0 }
    );
  }, [q, totals, patients]);

  // ── Excel ──────────────────────────────────────────────────────────────────
  const exportExcel = async () => {
    if (!from || !to || exporting) return;
    const qs = new URLSearchParams({ from, to });
    if (departmentId !== ALL) qs.set("departmentId", departmentId);
    // The file matches the screen: when the search narrows the list, send those patients
    if (q) qs.set("patientIds", [...patients, ...unscheduled].map((p) => p.id).join(","));
    setExporting(true);
    try {
      const name = await downloadServerReport({
        apiUrl: API_URL,
        token,
        path: `/api/usershifts/patient-roster/export?${qs}`,
        fallbackFilename: `BizBuddy_Patient_Roster_${from}_to_${to}.xlsx`,
      });
      toast.success(`Downloaded ${name}`);
    } catch (e) {
      toast.error(e.message || "Couldn't build the patient roster file");
    } finally {
      setExporting(false);
    }
  };

  // ── BB-173: expanded view ──────────────────────────────────────────────────
  useEffect(() => {
    try { if (localStorage.getItem(EXPANDED_KEY) === "1") setExpanded(true); } catch {}
    const mq = window.matchMedia("(max-width: 767px)");
    const onChange = () => setIsPhone(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const changeExpanded = useCallback((value) => {
    autoExpanded.current = false;
    setExpanded(value);
    try { localStorage.setItem(EXPANDED_KEY, value ? "1" : "0"); } catch {}
  }, []);

  // Esc leaves the expanded view and keeps the changes. An Esc that cancels a drag, or closes a
  // dialog or a list, does only that.
  const dragging = useRef(false);
  useEffect(() => { dragging.current = Boolean(dragItem); }, [dragItem]);
  useEffect(() => {
    if (!expanded) return;
    let duringDrag = false;
    const onCapture = () => { duringDrag = dragging.current; };
    const onKey = (e) => { if (e.key === "Escape" && !duringDrag && !e.defaultPrevented) changeExpanded(false); };
    window.addEventListener("keydown", onCapture, true);
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onCapture, true);
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [expanded, changeExpanded]);

  // ── BB-173: edit mode ──────────────────────────────────────────────────────
  const lockedDates = useMemo(() => new Set(data?.lockedDates || []), [data]);
  const canEditServer = !data || Array.isArray(data.lockedDates); // an older server has no editing
  const nothingToEdit = days.length > 0 && days.every((d) => lockedDates.has(d.key));

  // cellId → one slot on one day (every patient, also the ones the search hides)
  const cells = useMemo(() => {
    const map = new Map();
    if (!editing) return map;
    (data?.patients || []).forEach((p) => (p.slots || []).forEach((s) => days.forEach((d) => {
      const cellId = cellIdOf(s.key, d.key);
      const list = s.days?.[d.key] || [];
      const over = endedCells.has(cellId) || list.some((u) => u.lockedReason === "PAST");
      map.set(cellId, {
        cellId, shiftId: s.shiftId, slotKey: s.key, date: d.key, list,
        startTime: s.startTime, endTime: s.endTime, custom: s.custom, timeZone: s.timeZone,
        label: s.label || s.timeLabel, patientName: p.label || p.displayName,
        lockedText: lockedDates.has(d.key) ? "This day is over."
          : over ? "This shift is already over."
          : p.status && p.status !== "active" ? "This patient is inactive."
          : null,
      });
    })));
    return map;
  }, [editing, data, days, lockedDates, endedCells]);
  const selectedCell = selectedId ? cells.get(selectedId) || null : null;

  const startEdit = () => {
    prevDepartment.current = departmentId;
    setDepartmentId(ALL); // a replacement from another department must show in the grid
    setEditing(true);
    if (!expanded) { autoExpanded.current = true; setExpanded(true); }
  };
  const restoreDepartment = () => {
    if (prevDepartment.current != null) setDepartmentId(prevDepartment.current);
    prevDepartment.current = null;
  };
  const finishEdit = () => {
    draft.clear();
    setEditing(false);
    setSelectedId(null);
    restoreDepartment();
    if (autoExpanded.current) { autoExpanded.current = false; setExpanded(false); }
  };
  // Left the Patients view while editing: the filter goes back too
  useEffect(() => () => restoreDepartment(), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Anything that would lose the draft asks first
  const guard = (fn) => { if (dirty) setPendingLeave(() => fn); else fn(); };
  useEffect(() => {
    if (!leaveGuardRef) return;
    leaveGuardRef.current = dirty ? (fn) => setPendingLeave(() => fn) : null;
    return () => { leaveGuardRef.current = null; };
  }, [dirty, leaveGuardRef]);
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e) => { e.preventDefault(); e.returnValue = ""; };
    // Menu links change the page without a reload, so the browser's own warning doesn't see them
    const onLink = (e) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target.closest?.("a[href]");
      if (!a || a.getAttribute("href").startsWith("#") || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return; // leaves the site: onBeforeUnload
      e.preventDefault();
      e.stopPropagation();
      setPendingLeave(() => () => router.push(`${url.pathname}${url.search}${url.hash}`));
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onLink, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onLink, true);
    };
  }, [dirty, router]);

  // Mouse and touch; on phones there is no dragging (select a cell, then tap an employee)
  const mouseSensor = useSensor(MouseSensor, { activationConstraint: { distance: 6 } });
  const touchSensor = useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } });
  const sensors = useSensors(isPhone ? null : mouseSensor, isPhone ? null : touchSensor);

  const placeIn = (item, cell) => {
    if (saving || !cell) return;
    const message = draft.place(item, cell);
    if (message) toast.error(message);
  };
  const onDragEnd = ({ active, over }) => {
    setDragItem(null);
    if (over) placeIn(active.data.current, cells.get(over.id));
  };
  const removeName = (row, cell) => {
    const message = draft.remove(row, cell);
    if (message) toast.error(message);
  };

  const saveDraft = async () => {
    setEmptied(null);
    setSaving(true);
    try {
      const r = await fetch(`${API_URL}/api/usershifts/patient-roster/changes`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ changes: draft.payload() }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok) {
        const n = Number(j.data?.notified || 0);
        toast.success(`Roster updated.${n ? ` ${n === 1 ? "1 employee was" : `${n} employees were`} notified.` : ""}`);
        draft.clear();
        setVersion((v) => v + 1);
        fetchRoster(true);
      } else if (j.code === "ROSTER_CHANGES_REFUSED" && Array.isArray(j.errors)) {
        draft.markErrors(j.errors);
        setSearch(""); // a marked change must not stay hidden by the patient search
        toast.error("Nothing was saved. Fix the marked changes and save again.");
      } else {
        toast.error(j.message || "Couldn't save the roster. Your changes are still here.");
      }
    } catch {
      toast.error("Couldn't confirm the save. Your changes are still here; check your connection and try again.");
    }
    setSaving(false);
  };

  // A row only exists while someone is on it in these dates: say so before a save empties one
  const askSave = () => {
    const rows = [];
    (data?.patients || []).forEach((p) => (p.slots || []).forEach((s) => {
      const left = days.some((d) =>
        (s.days?.[d.key] || []).some((u) => !draft.goneById.has(u.userShiftId)) || draft.intoCell.has(cellIdOf(s.key, d.key)));
      if (!left) rows.push(`${p.displayName || p.label} · ${s.timeLabel || s.label}`);
    }));
    if (rows.length) setEmptied(rows);
    else saveDraft();
  };
  const failed = draft.changes.filter((c) => c.error);

  const move = (dir) => setRangeStart((w) => format(addDays(parseISO(w), dir * weeks * 7), "yyyy-MM-dd"));
  const rangeLabel = days.length ? `${format(parseISO(from), "MMM d")} – ${format(parseISO(to), "MMM d, yyyy")}` : "";
  const showsToday = todayStr && from && to && todayStr >= from && todayStr <= to;
  const colCount = days.length + 1;
  const exportDisabled = exporting || loading || !data || (q && patients.length + unscheduled.length === 0);

  const sz = fit
    ? { col: "", name: "w-[7.5rem] whitespace-normal px-1.5 py-1 text-[10px]", cell: "p-0.5", chip: "px-1 py-px text-[10px]", foot: "text-[10px]" }
    : compact
    ? { col: "min-w-[6rem]", name: "min-w-[9rem] text-xs py-1.5", cell: "p-1", chip: "px-1 py-0.5 text-[10px]", foot: "text-[10px]" }
    : { col: "min-w-[8.5rem]", name: "min-w-[11rem]", cell: "p-1.5", chip: "px-1.5 py-0.5 text-xs", foot: "text-[11px]" };

  const hoursLine = (t) => {
    if (!t || !Number(t.scheduledHours)) return null;
    return (
      <>
        <span className="font-semibold">{num(t.scheduledHours)}h</span>
        {Number(t.leaveHours) > 0 && <span className="text-muted-foreground"> ({num(t.leaveHours)}h on leave)</span>}
      </>
    );
  };

  // ── One slot row ───────────────────────────────────────────────────────────
  const renderSlot = (p, slot, idx) => (
    <TableRow key={`${p.id}|${slot.key}`} className={cn("align-top h-px", idx % 2 === 1 && "bg-muted/40")}>
      <TableCell
        className={cn(
          "sticky left-0 z-10 bg-background border-r whitespace-nowrap align-middle pl-6",
          idx % 2 === 1 && "bg-gradient-to-r from-muted/40 to-muted/40",
          sz.name
        )}
        title={`${slot.shiftName || "Shift"} · ${slot.timeLabel || slot.label}${slot.custom ? " (own times)" : ""}`}
      >
        <div className="font-medium">
          {compact ? slot.label : slot.timeLabel || slot.label}
          {slot.custom && <span className="ml-1 font-normal text-muted-foreground">(split)</span>}
        </div>
        {!compact && (
          <div className={cn("text-muted-foreground truncate max-w-[14rem]", sz.foot)}>
            {slot.shiftName}{slot.needsCover > 0 && <span className="font-semibold text-red-600"> · needs cover {slot.needsCover === 1 ? "1 day" : `${slot.needsCover} days`}</span>}
          </div>
        )}
      </TableCell>
      {days.map((d, i) => {
        const list = slot.days?.[d.key] || [];
        const isToday = d.key === todayStr;
        const uncovered = list.length > 0 && list.every((u) => u.leave);
        const cell = editing ? cells.get(cellIdOf(slot.key, d.key)) : null;
        if (cell) {
          return (
            <PatientRosterCell
              key={d.key}
              cell={cell}
              draft={draft}
              selected={selectedId === cell.cellId}
              canDrag={!isPhone && !saving}
              busy={saving}
              sz={sz}
              small={compact}
              className={cn(isToday && "bg-orange-50 dark:bg-orange-950/30", i > 0 && d.isSunday && "border-l")}
              onSelect={setSelectedId}
              onRemove={removeName}
              leaveText={leaveText}
              leaveTitle={leaveTitle}
            />
          );
        }
        return (
          <TableCell
            key={d.key}
            className={cn("h-px align-top", sz.cell, isToday && "bg-orange-50 dark:bg-orange-950/30", i > 0 && d.isSunday && "border-l")}
          >
            {list.length === 0 ? (
              <span className="block pt-1 text-center text-muted-foreground">·</span>
            ) : (
              <div className={cn("flex flex-col", compact ? "gap-0.5" : "gap-1")}>
                {uncovered && <div className={cn("font-bold text-red-600", sz.foot)}>Needs cover</div>}
                {list.map((u) => {
                  const l = u.leave;
                  return (
                    <div
                      key={u.userShiftId}
                      title={`${u.name}${u.department?.name ? ` · ${u.department.name}` : ""}${l ? ` · ${leaveTitle(l)}` : ""}`}
                      className={cn(
                        "rounded border leading-tight truncate",
                        sz.chip,
                        !l && "bg-card",
                        l?.status === "approved" && "border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200",
                        l?.status === "pending" && "border-yellow-200 bg-yellow-50 text-yellow-900 dark:border-yellow-900 dark:bg-yellow-950/40 dark:text-yellow-200"
                      )}
                    >
                      {l && <span className="font-semibold">{leaveText(l)} · </span>}
                      {shortName(u)}
                    </div>
                  );
                })}
              </div>
            )}
          </TableCell>
        );
      })}
    </TableRow>
  );

  // ── One patient block: band, slots, total ──────────────────────────────────
  const renderPatient = (p) => (
    <PatientBlock key={p.id}>
      <TableRow className="bg-muted/60 hover:bg-muted/60">
        <TableCell colSpan={colCount} className="py-1.5">
          <div className="sticky left-2 inline-flex items-baseline gap-2">
            <span className="font-semibold">{p.displayName || p.label}</span>
            {p.status && p.status !== "active" && <span className="text-xs text-muted-foreground">({p.status})</span>}
            <span className={cn("text-muted-foreground", sz.foot)}>
              {num(p.totals?.scheduledHours)}h {periodWord}
              {Number(p.totals?.leaveHours) > 0 && ` · ${num(p.totals.leaveHours)}h on leave`}
              {Number(p.totals?.needsCover) > 0 && <span className="font-semibold text-red-600"> · {slotsWord(p.totals.needsCover)} need cover</span>}
            </span>
          </div>
        </TableCell>
      </TableRow>
      {(p.slots || []).map((s, i) => renderSlot(p, s, i))}
      <TableRow className="hover:bg-transparent border-b-2">
        <TableCell className={cn("sticky left-0 z-10 bg-background border-r pl-6 text-muted-foreground", sz.name, sz.foot)}>Scheduled</TableCell>
        {days.map((d, i) => (
          <TableCell key={d.key} className={cn(!fit && "whitespace-nowrap", sz.cell, sz.foot, i > 0 && d.isSunday && "border-l")}>
            {hoursLine(p.days?.[d.key]) || <span className="text-muted-foreground">·</span>}
          </TableCell>
        ))}
      </TableRow>
    </PatientBlock>
  );

  const view = (
    <div className={expanded ? "fixed inset-0 z-50 flex flex-col gap-3 overflow-y-auto bg-background p-3 sm:p-4 md:overflow-hidden" : "space-y-3"}>
      {/* The page's own toasts are behind the expanded view (they live in the page's blurred panel) */}
      {expanded && <Toaster position="top-center" />}
      {/* Toolbar */}
      <div className="flex shrink-0 flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="icon" className="h-9 w-9" onClick={() => guard(() => move(-1))} disabled={!rangeStart || saving} aria-label="Previous">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="text-sm font-semibold min-w-[10rem] text-center">{rangeLabel || "…"}</span>
          <Button variant="outline" size="icon" className="h-9 w-9" onClick={() => guard(() => move(1))} disabled={!rangeStart || saving} aria-label="Next">
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="sm" className="h-9" onClick={() => guard(() => setRangeStart(weekOf(todayStr)))} disabled={!todayStr || showsToday || saving}>
            Today
          </Button>
          <Button variant="ghost" size="icon" className="h-9 w-9" onClick={() => guard(() => { draft.clear(); setVersion((v) => v + 1); fetchRoster(); })} disabled={loading || !from || saving} aria-label="Refresh">
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
          </Button>
          <Segmented options={RANGES} value={weeks} onChange={(w) => { if (w !== weeks && !saving) guard(() => setWeeks(w)); }} getId={(o) => o.weeks} />
          <Segmented options={PATIENT_DENSITIES} value={density} onChange={setDensity} />
          <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={exportExcel} disabled={exportDisabled}>
            {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
            {exporting ? "Building…" : "Export"}
          </Button>
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <Select value={departmentId} onValueChange={setDepartmentId} disabled={editing}>
            <SelectTrigger className="h-9 sm:w-52" title={editing ? "All departments are shown while editing" : undefined}>
              <SelectValue placeholder="All departments" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All departments</SelectItem>
              {departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search patient…" className="h-9 pl-8 sm:w-56" />
          </div>
          {!editing && canEditServer && (
            <Button
              size="sm"
              className="h-9 gap-1.5 bg-orange-500 text-white hover:bg-orange-600"
              onClick={startEdit}
              disabled={loading || !data || nothingToEdit}
              title={nothingToEdit ? "These days are over" : undefined}
            >
              <Pencil className="h-4 w-4" /> Edit roster
            </Button>
          )}
          <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={() => changeExpanded(!expanded)} title={expanded ? "Exit the expanded view (Esc)" : "Open the roster over the whole window"}>
            {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            {expanded ? "Exit" : "Expand"}
          </Button>
        </div>
      </div>

      {/* BB-173: edit bar */}
      {editing && (
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-md border px-3 py-2">
          <div className="min-w-0 flex-1 basis-60">
            <p className="text-sm font-semibold">{dirty ? changesWord(draft.changes.length) : "Editing the roster"}</p>
            <p className="text-xs text-muted-foreground">
              Changes apply to these days only. The recurring schedule stays the same. Hours update after you save.
            </p>
          </div>
          <Button variant="outline" size="sm" className="h-9" onClick={draft.clear} disabled={!dirty || saving}>Discard</Button>
          <Button size="sm" className="h-9 gap-1.5 bg-orange-500 text-white hover:bg-orange-600" onClick={askSave} disabled={!dirty || saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {saving ? "Saving…" : "Save changes"}
          </Button>
          <Button variant="ghost" size="sm" className="h-9" onClick={() => guard(finishEdit)} disabled={saving}>Done</Button>
        </div>
      )}
      {failed.length > 0 && (
        <div className="max-h-40 shrink-0 space-y-1 overflow-y-auto rounded-md border border-red-300 px-3 py-2 text-sm dark:border-red-900" role="alert">
          <p className="font-semibold text-destructive">Nothing was saved. Fix the marked changes and save again.</p>
          {failed.map((c) => (
            <div key={c.ref} className="flex flex-wrap items-baseline gap-x-2">
              <span>{describeChange(c)}:</span>
              <span className="text-destructive">{c.error}</span>
              <Button variant="link" size="sm" className="h-auto p-0" onClick={() => draft.undo(c.ref)} disabled={saving}>Undo</Button>
            </div>
          ))}
        </div>
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}

      {/* Summary line */}
      {!loading && data && !error && (
        <div className="shrink-0 rounded-md bg-muted/40 px-3 py-2 text-sm">
          {patientsWord(patients.length)} scheduled {periodWord}
          {shownTotals && (
            <>
              {" · "}<span className="font-semibold">{num(shownTotals.scheduledHours)}h</span> scheduled
              {Number(shownTotals.leaveHours) > 0 && <> · {num(shownTotals.leaveHours)}h on leave</>}
              {Number(shownTotals.needsCover) > 0 && (
                <span className="font-semibold text-red-600"> · {slotsWord(shownTotals.needsCover)} need cover</span>
              )}
            </>
          )}
          <span className="text-muted-foreground"> · {unscheduled.length} with no shifts</span>
        </div>
      )}

      {/* Sheet */}
      <DndContext
        sensors={sensors}
        collisionDetection={cellUnderPointer}
        onDragStart={({ active }) => setDragItem(active.data.current)}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragItem(null)}
      >
      <div className={cn("flex flex-col gap-3 md:flex-row", expanded && "shrink-0 md:min-h-0 md:flex-1 md:shrink")}>
      {/* One scroller for both directions, so the date header and the patient column both stay put */}
      <div className={cn("min-w-0 flex-1 overflow-auto rounded-md border", expanded ? "max-h-[60vh] md:max-h-none" : "max-h-[calc(100vh-8rem)]")}>
        <table className={cn("caption-bottom text-sm", fit ? "w-full table-fixed" : "w-max min-w-full")}>
          <TableHeader>
            <TableRow>
              <TableHead className={cn("sticky left-0 top-0 z-30 bg-background border-r shadow-[inset_0_-1px_0_hsl(var(--border))]", sz.name)}>Patient · slot</TableHead>
              {days.map((d, i) => {
                const isToday = d.key === todayStr;
                const people = dayTotals[d.key]?.people || 0;
                return (
                  <TableHead
                    key={d.key}
                    className={cn("sticky top-0 z-20 bg-background shadow-[inset_0_-1px_0_hsl(var(--border))]", sz.col, compact && "px-1.5", fit && "px-0.5", isToday && "bg-orange-500 text-white", i > 0 && d.isSunday && "border-l")}
                  >
                    <div className={cn("flex items-baseline justify-between gap-2 py-1", fit ? "justify-center text-[10px]" : compact ? "text-xs" : "text-sm")}>
                      <span className="whitespace-nowrap">
                        {d.dow} <span className="font-semibold">{compact ? d.day : d.label}</span>
                      </span>
                      {!loading && data && !q && !fit && (
                        <span className={cn("text-[10px] font-normal whitespace-nowrap", isToday ? "text-white/80" : "text-muted-foreground")}>
                          {people} on
                        </span>
                      )}
                    </div>
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {(!rangeStart || loading) ? (
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className={cn("sticky left-0 bg-background border-r", sz.name)}><Skeleton className="h-4 w-28" /></TableCell>
                  {(days.length ? days : Array.from({ length: 7 })).map((_d, j) => (
                    <TableCell key={j} className={sz.cell}><Skeleton className={compact ? "h-6 w-full" : "h-8 w-full"} /></TableCell>
                  ))}
                </TableRow>
              ))
            ) : !data ? (
              <TableRow>
                <TableCell colSpan={colCount} className="text-center text-sm text-muted-foreground py-10">
                  {error ? "Nothing to show." : "No data."}
                </TableCell>
              </TableRow>
            ) : (
              <>
                {patients.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={colCount} className="text-center text-sm text-muted-foreground py-8">
                      {q ? "No scheduled patients match this search." : `No patient has shifts ${periodWord}.`}
                    </TableCell>
                  </TableRow>
                )}
                {patients.map(renderPatient)}

                {/* Patients with no shifts: one collapsed line, expandable */}
                {unscheduled.length > 0 && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={colCount} className="py-2">
                      <button
                        type="button"
                        onClick={() => setShowUnscheduled((v) => !v)}
                        aria-expanded={showUnscheduled}
                        className="sticky left-2 flex max-w-[min(100%,48rem)] items-start gap-1.5 text-left text-xs rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {showUnscheduled ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />}
                        <span className="font-semibold whitespace-nowrap">
                          {patientsWord(unscheduled.length)} with no shifts {periodWord}
                        </span>
                        <span className={cn("text-muted-foreground", !showUnscheduled && "truncate")}>
                          {unscheduled.map((p) => p.displayName || p.label).join(" · ")}
                        </span>
                      </button>
                    </TableCell>
                  </TableRow>
                )}

                {/* Day totals (everyone; hidden while searching, since they don't follow the search) */}
                {!q && patients.length > 0 && (
                  <TableRow className="bg-muted/60 hover:bg-muted/60">
                    <TableCell className={cn("sticky left-0 z-10 border-r bg-background bg-gradient-to-r from-muted/60 to-muted/60 font-semibold", sz.name)}>
                      Day totals
                    </TableCell>
                    {days.map((d, i) => {
                      const t = dayTotals[d.key];
                      return (
                        <TableCell key={d.key} className={cn("align-top", !fit && "whitespace-nowrap", sz.cell, sz.foot, i > 0 && d.isSunday && "border-l")}>
                          {t && Number(t.scheduledHours) > 0 ? (
                            <>
                              <div>{hoursLine(t)}</div>
                              <div className="text-muted-foreground">{t.people === 1 ? "1 person" : `${t.people || 0} people`}</div>
                              {Number(t.needsCover) > 0 && <div className="font-semibold text-red-600">{slotsWord(t.needsCover)} need cover</div>}
                            </>
                          ) : (
                            <span className="text-muted-foreground">·</span>
                          )}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                )}
              </>
            )}
          </TableBody>
        </table>
      </div>
      {editing && (
        <PatientRosterPanel
          cell={selectedCell}
          changes={draft.changes}
          token={token}
          API_URL={API_URL}
          version={version}
          draggable={!isPhone}
          busy={saving}
          onPick={(e) => placeIn({ type: "employee", person: e }, selectedCell)}
          onEnded={(id) => setEndedCells((s) => new Set(s).add(id))}
          className={cn("md:w-72 md:shrink-0", expanded ? "max-h-[60vh] md:max-h-none" : "max-h-[60vh] md:max-h-[calc(100vh-8rem)]")}
        />
      )}
      </div>
      {/* In <body>: the page's animated layout would shift a fixed element */}
      {editing && createPortal(
        <DragOverlay dropAnimation={null} modifiers={[atPointer]} className="pointer-events-none">
          {dragItem && (
            <div className="w-max max-w-[14rem] truncate rounded border border-orange-400 bg-card px-2 py-1 text-xs font-medium shadow-lg">
              {dragItem.person.name || shortName(dragItem.person)}
            </div>
          )}
        </DragOverlay>,
        document.body
      )}
      </DndContext>

      {/* Legend */}
      {!loading && data && (
        <div className={cn("flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground", expanded && "hidden md:flex")}>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm border border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/40" /> Approved leave
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm border border-yellow-200 bg-yellow-50 dark:border-yellow-900 dark:bg-yellow-950/40" /> Pending leave
          </span>
          <span><span className="font-bold text-red-600">Needs cover</span>: everyone on the slot is on leave</span>
          {(data.legend || []).length > 0 && (
            <span>{data.legend.map((l) => `${l.code} = ${l.name}`).join(" · ")}</span>
          )}
          <span>Hours are the shift times, no lunch or break deduction</span>
          <span className="inline-flex items-center gap-1"><Moon className="h-3 w-3" /> Overnight shifts count on the day they start</span>
        </div>
      )}

      {/* BB-173: leaving with unsaved changes */}
      <Dialog open={Boolean(pendingLeave)} onOpenChange={(open) => { if (!open) setPendingLeave(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Discard your changes?</DialogTitle>
            <DialogDescription>You have {changesWord(draft.changes.length)} on the roster. They will be lost if you continue.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setPendingLeave(null)}>Keep editing</Button>
            <Button variant="destructive" onClick={() => { const go = pendingLeave; setPendingLeave(null); draft.clear(); go?.(); }}>Discard changes</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* BB-173: rows this save leaves with nobody */}
      <Dialog open={Boolean(emptied)} onOpenChange={(open) => { if (!open) setEmptied(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{emptied?.length === 1 ? "This row will disappear" : "These rows will disappear"}</DialogTitle>
            <DialogDescription>
              No one is left on {emptied?.length === 1 ? "this shift" : "these shifts"} {periodWord}, so the roster won&apos;t show {emptied?.length === 1 ? "it" : "them"} after you save.
              To fill {emptied?.length === 1 ? "it" : "them"} again, assign someone from the schedule.
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-48 list-disc space-y-1 overflow-y-auto pl-5 text-sm">
            {(emptied || []).map((row) => <li key={row}>{row}</li>)}
          </ul>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setEmptied(null)}>Cancel</Button>
            <Button className="bg-orange-500 text-white hover:bg-orange-600" onClick={saveDraft}>Save anyway</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );

  // Expanded: drawn in <body>, since the page's animated layout would trap a fixed element
  return expanded ? <ModalPortal>{view}</ModalPortal> : view;
}

// Groups a patient's rows without adding DOM (keeps the table valid)
function PatientBlock({ children }) {
  return <>{children}</>;
}
