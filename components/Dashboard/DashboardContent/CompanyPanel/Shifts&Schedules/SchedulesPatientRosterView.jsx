"use client";

// BB-159: Schedules → Roster → Patients. The Roster turned around: one block per patient,
// one row per slot (the patient's shift template times; a split assignment with its own times
// gets its own row), one column per day, each cell = the employees on that slot that day.
// Only for companies with Patient billing on (BB-154); the server answers 403 PATIENT_BILLING_OFF
// otherwise. View only.
// Data:   GET /api/usershifts/patient-roster?from&to[&departmentId][&patientIds] (max 62 days)
// Excel:  GET /api/usershifts/patient-roster/export (same parameters)
// Leave in a cell: approved = light red, pending = light yellow; everyone on the slot on leave =
// "Needs cover" (bold red). Hours are the shift times, no lunch or break deduction (it's a
// schedule; billable hours are in the Patient Hours report).
// The date range, weeks, density and department are shared with the Employees view (Schedules.jsx).

import { useState, useEffect, useMemo, useCallback } from "react";
import { addDays, format, parseISO, startOfWeek } from "date-fns";
import { ChevronLeft, ChevronRight, ChevronDown, Search, RefreshCw, FileSpreadsheet, Loader2, Moon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { downloadServerReport } from "@/lib/reportDownload";
import { RANGES, DENSITIES, Segmented } from "./SchedulesRosterView";

const ALL = "all";
const num = (n) => String(Number(Number(n || 0).toFixed(2)));
const patientsWord = (n) => (n === 1 ? "1 patient" : `${n} patients`);
const slotsWord = (n) => (n === 1 ? "1 slot" : `${n} slots`);

// "Jordan B." (first name + last initial); falls back to the full name
const shortName = (p) => {
  const first = p.firstName?.trim();
  const last = p.lastName?.trim();
  if (first && last) return `${first} ${last[0]}.`;
  return p.name || first || last || "—";
};

const leaveText = (l) => (l.status === "pending" ? `${l.code} (pending)` : l.code);
const leaveTitle = (l) => `${l.name || l.code}${l.status === "pending" ? " (pending approval)" : ""}${l.paid === false ? " · unpaid" : ""}`;

const MESSAGES = {
  PATIENT_BILLING_OFF: "Patient billing is off for this company.",
  INVALID_QUERY: "These dates can't be shown (at most 62 days).",
  FORBIDDEN: "You can't view that department.",
};

export default function SchedulesPatientRosterView({ departments = [], token, API_URL, shared, onBillingOff }) {
  const { rangeStart, setRangeStart, weeks, setWeeks, density, setDensity, departmentId, setDepartmentId } = shared;
  const [companyTimezone, setCompanyTimezone] = useState(null);
  const [search, setSearch] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [showUnscheduled, setShowUnscheduled] = useState(false);
  const [exporting, setExporting] = useState(false);
  const compact = density === "compact";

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
  const fetchRoster = useCallback(async () => {
    if (!token || !from || !to) return;
    setLoading(true);
    setError(null);
    setData(null); // never show another range's names under these dates
    try {
      const qs = new URLSearchParams({ from, to });
      if (departmentId !== ALL) qs.append("departmentId", departmentId);
      const r = await fetch(`${API_URL}/api/usershifts/patient-roster?${qs}`, { headers: { Authorization: `Bearer ${token}` } });
      const j = await r.json().catch(() => ({}));
      if (r.ok) setData(j.data || null);
      else {
        if (j.code === "PATIENT_BILLING_OFF") onBillingOff?.();
        setError(MESSAGES[j.code] || j.message || "Failed to load the patient roster");
      }
    } catch {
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

  const move = (dir) => setRangeStart((w) => format(addDays(parseISO(w), dir * weeks * 7), "yyyy-MM-dd"));
  const rangeLabel = days.length ? `${format(parseISO(from), "MMM d")} – ${format(parseISO(to), "MMM d, yyyy")}` : "";
  const showsToday = todayStr && from && to && todayStr >= from && todayStr <= to;
  const colCount = days.length + 1;
  const exportDisabled = exporting || loading || !data || (q && patients.length + unscheduled.length === 0);

  const sz = compact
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
          <TableCell key={d.key} className={cn("whitespace-nowrap", sz.cell, sz.foot, i > 0 && d.isSunday && "border-l")}>
            {hoursLine(p.days?.[d.key]) || <span className="text-muted-foreground">·</span>}
          </TableCell>
        ))}
      </TableRow>
    </PatientBlock>
  );

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="icon" className="h-9 w-9" onClick={() => move(-1)} disabled={!rangeStart} aria-label="Previous">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="text-sm font-semibold min-w-[10rem] text-center">{rangeLabel || "…"}</span>
          <Button variant="outline" size="icon" className="h-9 w-9" onClick={() => move(1)} disabled={!rangeStart} aria-label="Next">
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="sm" className="h-9" onClick={() => setRangeStart(weekOf(todayStr))} disabled={!todayStr || showsToday}>
            Today
          </Button>
          <Button variant="ghost" size="icon" className="h-9 w-9" onClick={fetchRoster} disabled={loading || !from} aria-label="Refresh">
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
          </Button>
          <Segmented options={RANGES} value={weeks} onChange={setWeeks} getId={(o) => o.weeks} />
          <Segmented options={DENSITIES} value={density} onChange={setDensity} />
          <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={exportExcel} disabled={exportDisabled}>
            {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
            {exporting ? "Building…" : "Export"}
          </Button>
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <Select value={departmentId} onValueChange={setDepartmentId}>
            <SelectTrigger className="h-9 sm:w-52">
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
        </div>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {/* Summary line */}
      {!loading && data && !error && (
        <div className="rounded-md bg-muted/40 px-3 py-2 text-sm">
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
      <div className="rounded-md border overflow-x-auto">
        <Table className="w-max min-w-full">
          <TableHeader>
            <TableRow>
              <TableHead className={cn("sticky left-0 z-10 bg-background border-r", sz.name)}>Patient · slot</TableHead>
              {days.map((d, i) => {
                const isToday = d.key === todayStr;
                const people = dayTotals[d.key]?.people || 0;
                return (
                  <TableHead
                    key={d.key}
                    className={cn(sz.col, compact && "px-1.5", isToday && "bg-orange-500 text-white", i > 0 && d.isSunday && "border-l")}
                  >
                    <div className={cn("flex items-baseline justify-between gap-2 py-1", compact ? "text-xs" : "text-sm")}>
                      <span className="whitespace-nowrap">
                        {d.dow} <span className="font-semibold">{compact ? d.day : d.label}</span>
                      </span>
                      {!loading && data && !q && (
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
                        <TableCell key={d.key} className={cn("align-top whitespace-nowrap", sz.cell, sz.foot, i > 0 && d.isSunday && "border-l")}>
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
        </Table>
      </div>

      {/* Legend */}
      {!loading && data && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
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
    </div>
  );
}

// Groups a patient's rows without adding DOM (keeps the table valid)
function PatientBlock({ children }) {
  return <>{children}</>;
}
