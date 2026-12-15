// Employee Leave Requests — inline table + side panel
"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  Calendar,
  CalendarPlus,
  CalendarDays,
  CalendarX,
  CheckCircle2,
  XCircle,
  FileText,
  TrendingUp,
  Clock,
  User,
  Plus,
  Send,
  Loader2,
  AlertCircle,
  Briefcase,
  Heart,
  Umbrella,
  Baby,
  ShieldCheck,
  ChevronsLeft,
  ChevronsRight,
  ChevronUp,
  ChevronDown,
  ArrowUpDown,
  Search,
  X,
  RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import useAuthStore from "@/store/useAuthStore";
import socketService from "@/lib/socketService";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import CutoffDateRangeFilter, { periodRangeKey } from "@/components/common/CutoffDateRangeFilter";
import { resolveLeavePayOutcome } from "@/lib/leaveBalanceUtils";
import { sharedLeaveWindows, workedText } from "@/lib/leaveWindows";
import LeaveWindowsHint from "@/components/common/LeaveWindowsHint";

const API_URL = process.env.NEXT_PUBLIC_API_URL;

const toLocalDate = (dateStr) => {
  const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
};

const fmtDate = (dateStr) =>
  toLocalDate(dateStr).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

const fmtFullDate = (dateStr) =>
  toLocalDate(dateStr).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

const fmtSubmitted = (isoStr) =>
  new Date(isoStr).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

// Older servers only: shift times are stored as wall-clock times in UTC, so they're read in
// UTC and never converted to the computer's zone (8:00 AM showed as 4:00 PM in Manila).
const fmtShiftTime = (t) => {
  if (!t) return "—";
  try {
    return new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "UTC" });
  } catch {
    return t;
  }
};

// BB-124: one line per server punch-overlap entry. Uses the server's *Local
// strings ("2026-11-09 6:51 AM"), already in the day's own zone (`timeZone`:
// the shift's zone on a shift day, else the company zone) — display-ready, no
// conversion here. `zoneLabel` ("Manila") is appended so the zone is explicit.
// The date prefix is dropped when it matches the conflict's day.
const overlapTime = (local, date) =>
  local && date && local.startsWith(`${date} `) ? local.slice(date.length + 1) : (local ?? "");
const overlapZone = (o) => (o.zoneLabel ? ` (${o.zoneLabel} time)` : "");

function fmtPunchOverlap(o) {
  const day = o.date ? fmtDate(o.date) : "";
  const punchIn = overlapTime(o.punchInLocal, o.date);
  if (o.stillClockedIn) return `${day} — you are clocked in since ${punchIn}${overlapZone(o)}`;
  const punchOut = overlapTime(o.punchOutLocal, o.date);
  const from = overlapTime(o.leaveFromLocal, o.date);
  const to   = overlapTime(o.leaveToLocal, o.date);
  return `${day} — you punched ${punchIn} – ${punchOut}; this leave covers ${from} – ${to}${overlapZone(o)}`;
}

const daysBetween = (s, e) =>
  Math.floor((toLocalDate(e) - toLocalDate(s)) / 864e5) + 1;

const STATUS_CFG = {
  pending:           { bg: "#faeeda", color: "#633806", label: "Pending",       Icon: Clock },
  pending_secondary: { bg: "#EEEDFE", color: "#3C3489", label: "Pending final", Icon: Clock },
  approved:          { bg: "#eaf3de", color: "#3b6d11", label: "Approved",      Icon: CheckCircle2 },
  rejected:          { bg: "#fcebeb", color: "#791f1f", label: "Rejected",      Icon: XCircle },
  cancelled:         { bg: "#f5f5f3", color: "#888",    label: "Cancelled",     Icon: XCircle },
  // BB-125: approved, but every day was punched and the punch was honored
  reverted:          { bg: "#eef2f6", color: "#475569", label: "Reverted",      Icon: RotateCcw },
};

// BB-125: shown on reverted days and in the request details
const REVERT_EXPLANATION = "Approved, but the employee punched in on this day. The punch was paid and the leave hours were returned to their balance.";

// BB-125: an approved leave with some (not all) days reverted
const isPartlyReverted = (leave) => leave?.status === "approved" && !!leave?.reversion;

// ── BB-168: per-day leave preview (GET /api/leaves/affected-schedules → days[]) ──
const dayDateOf = (d) => {
  const v = typeof d === "string" ? d : d?.date;
  return v ? String(v).slice(0, 10) : null;
};
const fmtHrs = (h) => `${Number(h || 0).toFixed(2).replace(/\.?0+$/, "")}h`;
const shortDay = (iso) => toLocalDate(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const windowText = (w) => (w.start === w.end ? "Whole day" : `${w.start ?? ""} – ${w.end ?? ""}`); // midnight to midnight
const zoneOf = (list) => {
  const z = (list || []).find((w) => w?.zoneLabel)?.zoneLabel;
  return z ? ` (${z} time)` : "";
};

/** One day of the request: what the leave covers that day (the server works it out) */
function LeavePreviewDay({ day, last, shifts, shiftSelection, onToggleShift, shiftTime }) {
  const iso = dayDateOf(day);
  const leave = Array.isArray(day.leave) ? day.leave : [];
  const refused = day.status === "worked" || day.status === "clocked_in";
  const off = day.status === "off";
  let detail;
  if (day.status === "leave") {
    detail = <span>{leave.map((w) => `${w.shiftName ? `${w.shiftName} ` : ""}${windowText(w)}`).join(", ")}{zoneOf(leave)}</span>;
  } else if (day.status === "partial") {
    detail = (
      <span>
        Leave <span className="font-medium text-neutral-700 dark:text-neutral-200">{leave.map(windowText).join(", ")}</span>{zoneOf(leave)}
        {day.punches?.length ? <span className="text-neutral-400"> (worked {workedText(day.punches)})</span> : null}
      </span>
    );
  } else if (day.status === "worked") {
    detail = <span className="text-red-600 dark:text-red-400">You worked your whole shift on {shortDay(iso)}, nothing to take</span>;
  } else if (day.status === "clocked_in") {
    detail = <span className="text-red-600 dark:text-red-400">You&apos;re still clocked in on {shortDay(iso)}. Clock out first</span>;
  } else if (day.status === "default") {
    detail = <span>No shift scheduled{leave.length ? ` · ${leave.map(windowText).join(", ")}` : " · uses the times above"}</span>;
  } else {
    detail = <span>Not counted</span>;
  }
  return (
    <div className={`flex items-start justify-between gap-3 px-3 py-2 ${last ? "" : "border-b border-neutral-200 dark:border-neutral-700"} ${refused ? "bg-red-50/60 dark:bg-red-950/10" : ""} ${off ? "opacity-50" : ""}`}>
      <div className="min-w-0">
        <div className="text-xs font-medium">{fmtDate(iso)}</div>
        {/* With checkboxes below, a whole-shift day's times are already there: don't say them twice */}
        {!(day.status === "leave" && shifts.length >= 2) && (
          <div className="text-[11px] text-neutral-500 mt-0.5">{detail}</div>
        )}
        {/* BB-054: a day with 2+ rostered shifts (e.g. Driver/Aide AM, Regular, PM): pick which ones */}
        {shifts.length >= 2 && (
          <div className="mt-1.5 flex flex-col gap-1">
            {shifts.map((sh) => (
              <label key={sh.userShiftId} className="flex items-center gap-2 text-[11px] text-neutral-600 dark:text-neutral-300 cursor-pointer">
                <Checkbox
                  checked={shiftSelection[sh.userShiftId] !== false}
                  onCheckedChange={(v) => onToggleShift(sh.userShiftId, !!v)}
                />
                <span>{sh.shiftName} <span className="text-neutral-400">{shiftTime(sh)}</span></span>
              </label>
            ))}
          </div>
        )}
      </div>
      <div className={`text-xs font-medium whitespace-nowrap ${refused || off ? "text-neutral-400 line-through" : "text-orange-600"}`}>
        {fmtHrs(day.hours)}
      </div>
    </div>
  );
}

function PartlyRevertedTag() {
  return (
    <span title={REVERT_EXPLANATION} style={{ background: "#eef2f6", color: "#475569", padding: "3px 8px", borderRadius: 20, fontSize: 11, fontWeight: 500, display: "inline-flex", alignItems: "center", gap: 4, whiteSpace: "nowrap" }}>
      <RotateCcw size={11} />
      Partly reverted
    </span>
  );
}

const LEAVE_ICONS = {
  "Sick Leave":      Heart,
  "Personal Leave":  User,
  "Vacation Leave":  Umbrella,
  "Maternity Leave": Baby,
  "Paternity Leave": Baby,
  "Emergency Leave": AlertCircle,
};

function StatusPill({ status }) {
  const cfg = STATUS_CFG[status] ?? STATUS_CFG.pending;
  return (
    <span style={{ background: cfg.bg, color: cfg.color, padding: "3px 8px", borderRadius: 20, fontSize: 11, fontWeight: 500, display: "inline-flex", alignItems: "center", gap: 4, whiteSpace: "nowrap" }}>
      <cfg.Icon size={11} />
      {cfg.label}
    </span>
  );
}

// Takes the full leave record (not just isPaid) so it can derive the real
// outcome once approved — see resolveLeavePayOutcome's doc comment.
function PayPill({ leave }) {
  const outcome = resolveLeavePayOutcome(leave);
  if (!outcome) return null;
  if (outcome === "partial") return <span style={{ background: "#f3e8ff", color: "#7c3aed", padding: "3px 8px", borderRadius: 20, fontSize: 11, fontWeight: 500 }}>Partially Paid</span>;
  if (outcome === "paid") return <span style={{ background: "#eaf3de", color: "#3b6d11", padding: "3px 8px", borderRadius: 20, fontSize: 11, fontWeight: 500 }}>Paid Leave</span>;
  return <span style={{ background: "#f5f5f3", color: "#888", padding: "3px 8px", borderRadius: 20, fontSize: 11, fontWeight: 500, border: "0.5px solid #d0d0d0" }}>Unpaid Leave</span>;
}

const BOX     = { background: "#fff", border: "0.5px solid #e5e5e5", borderRadius: 12 };
const SEC_LBL = { fontSize: 10, fontWeight: 500, letterSpacing: "0.06em", textTransform: "uppercase", color: "#bbb", marginBottom: 8, marginTop: 14 };
const FIELD_LABEL = { fontSize: 11, fontWeight: 500, color: "#888", display: "flex", alignItems: "center", gap: 4 };
const INPUT_BASE  = { width: "100%", fontSize: 12, fontFamily: "inherit", borderRadius: 8, background: "#fff", color: "#1a1a1a", padding: "0 10px", height: 34 };
const PER_PAGE = 10;

export default function EmployeeLeaveRequests() {
  const { token } = useAuthStore();

  // ── Data ──────────────────────────────────────────────────────────────────
  const [leaves,  setLeaves]  = useState([]);
  const [loading, setLoading] = useState(false);

  // ── Table UI ──────────────────────────────────────────────────────────────
  const [search,      setSearch]      = useState("");
  const [activeTab,   setActiveTab]   = useState("all");
  const [sortKey,     setSortKey]     = useState("createdAt");
  const [sortDir,     setSortDir]     = useState(-1);
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedRow, setSelectedRow] = useState(null);
  const [cancelling,  setCancelling]  = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [cancelNote,        setCancelNote]        = useState("");

  // ── Date range filter ─────────────────────────────────────────────────────
  const [cutoffPeriods,    setCutoffPeriods]    = useState([]);
  const [selectedCutoffId, setSelectedCutoffId] = useState("all");
  const [dateFrom,    setDateFrom]    = useState("");
  const [dateTo,      setDateTo]      = useState("");
  const [pendingFrom, setPendingFrom] = useState("");
  const [pendingTo,   setPendingTo]   = useState("");

  // Actual day-by-day paid/unpaid outcome — GET /:id/days, only meaningful once decided
  const [dayBreakdown,        setDayBreakdown]        = useState([]);
  const [dayBreakdownLoading, setDayBreakdownLoading] = useState(false);
  // BB-168: pending requests get a preview of what the leave covers: { totalHours } (null = decided)
  const [dayPreview,          setDayPreview]          = useState(null);

  // BB-124 (added task): company zone, so leave times only name their zone when it
  // differs (e.g. Manila shifts in a Los Angeles company). null → zone always shown.
  const [companyTz, setCompanyTz] = useState(null);
  // BB-160: leave notice rule — days of notice when on, null when off
  const [noticeDays, setNoticeDays] = useState(null);
  useEffect(() => {
    if (!token) return;
    fetch(`${API_URL}/api/company-settings`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => {
        setCompanyTz(j?.data?.timezone || null);
        const d = Number(j?.data?.leaveNoticeDays);
        setNoticeDays(j?.data?.leaveNoticeEnabled === true && d >= 1 ? d : null);
      })
      .catch(() => { setCompanyTz(null); setNoticeDays(null); });
  }, [token]);

  // BB-160: earliest From date = today in the company zone + notice days ("YYYY-MM-DD")
  const noticeEarliest = useMemo(() => {
    if (!noticeDays) return null;
    let today;
    try { today = new Date().toLocaleDateString("en-CA", companyTz ? { timeZone: companyTz } : undefined); }
    catch { today = new Date().toLocaleDateString("en-CA"); }
    const [y, m, d] = today.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + noticeDays)).toISOString().slice(0, 10);
  }, [noticeDays, companyTz]);
  const noticeEarliestLabel = noticeEarliest
    ? new Date(`${noticeEarliest}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
    : "";
  const noticeText = noticeDays
    ? `Leave must be filed at least ${noticeDays === 1 ? "1 day" : `${noticeDays} days`} ahead (from ${noticeEarliestLabel}). Days you already punched are exempt.`
    : "";

  // Day breakdown grouped by date (BB-045 split days), and the times shared by every day
  const dayGroups = useMemo(() => Object.values(
    dayBreakdown.reduce((acc, d) => {
      (acc[d.date] ??= []).push(d);
      return acc;
    }, {})
  ), [dayBreakdown]);
  const dayShared = useMemo(() => sharedLeaveWindows(dayGroups, companyTz), [dayGroups, companyTz]);

  // ── Form modal ────────────────────────────────────────────────────────────
  const [modalOpen,        setModalOpen]        = useState(false);
  const [policies,         setPolicies]         = useState([]);
  const [loadingPolicies,  setLoadingPolicies]  = useState(false);
  // BB-098 — per-policy { expired, creditLots, nextExpiration } from GET /leaves/balances
  const [creditDetails,    setCreditDetails]    = useState({});
  const [leaveType,        setLeaveType]        = useState("");
  const [approverId,       setApproverId]       = useState("");
  const [reason,           setReason]           = useState("");
  const [startDate,        setStartDate]        = useState("");
  const [startTime,        setStartTime]        = useState("08:00");
  const [endDate,          setEndDate]          = useState("");
  const [endTime,          setEndTime]          = useState("17:00");
  const [approvers,        setApprovers]        = useState([]);
  const [supervisors,      setSupervisors]      = useState([]);
  const [loadingApprovers, setLoadingApprovers] = useState(false);
  const [affectedSchedules,   setAffectedSchedules]   = useState([]);
  const [loadingSchedules,    setLoadingSchedules]     = useState(false);
  // BB-054: which real (non-fallback) shifts on a multi-shift day stay part of
  // this leave — { [userShiftId]: boolean }, defaults to true (selected) below.
  const [shiftSelection,   setShiftSelection]   = useState({});
  // BB-054: whether an unplotted weekend day counts as deductible — a real
  // scheduled shift on a weekend is always deductible regardless of this.
  const [includeWeekends,  setIncludeWeekends]  = useState(true);
  const [errors,           setErrors]           = useState({});
  const [submitting,       setSubmitting]       = useState(false);
  // BB-124: punches the leave would overlap — preview from /affected-schedules
  // (doesn't know about unticked shifts) and the final 409 from /submit.
  const [punchOverlaps,    setPunchOverlaps]    = useState([]);
  const [submitConflicts,  setSubmitConflicts]  = useState([]);
  // BB-168: the server's per-day plan (null = older server → the old shift list), its total,
  // the days it refuses, and a refusal from submit ({ code, message, dates })
  const [previewDays,      setPreviewDays]      = useState(null);
  const [previewTotal,     setPreviewTotal]     = useState(null);
  const [previewRefused,   setPreviewRefused]   = useState([]);
  const [submitRefusal,    setSubmitRefusal]    = useState(null);
  const scheduleTimerRef = useRef(null);

  // ── Derived / computed ────────────────────────────────────────────────────
  const selectedPolicy = useMemo(
    () => policies.find(p => p.leaveType === leaveType) ?? null,
    [leaveType, policies]
  );
  // "paid" | "unpaid" — the employee's free choice, only meaningful when the
  // policy permits both (see docs/CLIENT_LEAVE_CONTRACT.md Phase 2 §2).
  const [payMode, setPayMode] = useState("paid");
  useEffect(() => { setPayMode("paid"); }, [leaveType]);

  const policyAllowsPaid   = selectedPolicy ? selectedPolicy.isPaid !== false   : true;
  const policyAllowsUnpaid = selectedPolicy ? selectedPolicy.isNotPaid !== false : false;
  const bothPayModesAllowed = policyAllowsPaid && policyAllowsUnpaid;
  const resolvedIsPaid = !selectedPolicy
    ? true
    : bothPayModesAllowed
      ? payMode === "paid"
      : policyAllowsPaid;

  const duration = useMemo(() => {
    if (!startDate || !endDate) return null;
    const d = Math.round((new Date(endDate) - new Date(startDate)) / 864e5) + 1;
    return d > 0 ? d : null;
  }, [startDate, endDate]);

  const duplicateConflict = useMemo(() => {
    if (!startDate || !endDate) return null;
    const newStart = new Date(startDate);
    const newEnd   = new Date(endDate);
    return leaves.find(r => {
      if (!["pending", "pending_secondary", "approved"].includes(r.status)) return false;
      const s = new Date(r.startDate.slice(0, 10));
      const e = new Date(r.endDate.slice(0, 10));
      return newStart <= e && s <= newEnd;
    }) ?? null;
  }, [startDate, endDate, leaves]);

  // Fallback (no-shift) days come back from /affected-schedules with
  // userShiftId: null — only real plotted shifts belong in this list, or
  // POST /leaves/submit's `id: { in: affectedShiftIds } }` query chokes on
  // the null entry.
  const affectedShiftIds = useMemo(
    () => affectedSchedules.filter(s => s.userShiftId).map(s => s.userShiftId),
    [affectedSchedules]
  );

  // BB-054: real shift ids the employee explicitly deselected on a multi-shift
  // day — kept separate from affectedShiftIds (rather than removed from it) so
  // deselecting every shift on a day still sends a non-empty signal instead of
  // silently vanishing under the "omit if empty" convention above.
  const excludedShiftIds = useMemo(
    () => affectedSchedules
      .filter(s => s.userShiftId && shiftSelection[s.userShiftId] === false)
      .map(s => s.userShiftId),
    [affectedSchedules, shiftSelection]
  );

  // BB-168: the preview follows the shift checkboxes too. A string key (not the array) so a
  // refetch that returns the same selection doesn't fetch again.
  const excludedKey = useMemo(
    () => Object.keys(shiftSelection).filter(id => shiftSelection[id] === false).sort().join(","),
    [shiftSelection]
  );

  // BB-160 + BB-168: a day already punched is exempt from the notice rule (leaving mid-day
  // sick can be filed the same day). Without the preview, any day too soon blocks.
  const noticeBlocked = useMemo(() => {
    if (!noticeEarliest || !startDate || startDate >= noticeEarliest) return false;
    if (!previewDays) return true;
    return previewDays.some(d => {
      const iso = dayDateOf(d);
      return iso && iso < noticeEarliest && d.status !== "off" && !(d.punches?.length);
    });
  }, [noticeEarliest, startDate, previewDays]);

  // BB-168: days that can't be taken (whole shift worked / still clocked in)
  const refusedDates = useMemo(() => {
    const set = new Set(previewRefused);
    (previewDays || []).forEach(d => { if (d.status === "worked" || d.status === "clocked_in") set.add(dayDateOf(d)); });
    (submitRefusal?.dates || []).forEach(x => set.add(x));
    return [...set].filter(Boolean).sort();
  }, [previewRefused, previewDays, submitRefusal]);

  // Still clocked in → clock out first; whole shift worked → leave the day out
  const clockedInDates = useMemo(() => {
    const set = new Set((previewDays || []).filter(d => d.status === "clocked_in").map(dayDateOf));
    if (submitRefusal?.code === "LEAVE_DAY_CLOCKED_IN") submitRefusal.dates.forEach(x => set.add(x));
    return refusedDates.filter(x => set.has(x));
  }, [previewDays, submitRefusal, refusedDates]);
  const workedDates = refusedDates.filter(x => !clockedInDates.includes(x));

  // BB-168: the From/To times only matter on days with no shift
  const showTimeInputs = previewDays ? previewDays.some(d => d.status === "default") : true;
  const previewHours = previewDays
    ? (previewTotal ?? previewDays.reduce((s, d) => s + (Number(d.hours) || 0), 0))
    : null;

  // How many real shifts land on each date — only dates with 2+ get a
  // per-shift checkbox; a single shift or a fallback day is unambiguous.
  const realShiftCountByDate = useMemo(() => {
    const counts = {};
    affectedSchedules.forEach(s => {
      if (s.isFallback) return;
      const d = s.assignedDate.slice(0, 10);
      counts[d] = (counts[d] || 0) + 1;
    });
    return counts;
  }, [affectedSchedules]);

  const totalAffectedHours = useMemo(
    () => affectedSchedules.reduce((sum, s) => {
      if (s.userShiftId && shiftSelection[s.userShiftId] === false) return sum;
      return sum + (Number(s.scheduledHours) || 0);
    }, 0),
    [affectedSchedules, shiftSelection]
  );

  // BB-048: the entered daily time window only ever prices a day with no real
  // shift plotted — if a real shift already covers every day in the range,
  // the window is inert for this request, so the pickers are greyed out.
  const hasRealShiftDay = useMemo(
    () => affectedSchedules.some(s => !s.isFallback),
    [affectedSchedules]
  );
  // Older server (no per-day plan): the times stay visible but greyed out on shift days
  const timesDisabled = !previewDays && hasRealShiftDay;
  const hasFallbackDay = useMemo(
    () => affectedSchedules.some(s => s.isFallback),
    [affectedSchedules]
  );

  // Date range filter, by leave period (startDate–endDate) — a request overlaps the
  // selected range if its period intersects it at all, so a leave spanning across a
  // cutoff boundary still shows up. Stats and status tabs derive from this filtered
  // set (not the raw `leaves`) so the numbers stay consistent with whatever the table
  // is actually showing.
  const dateFilteredLeaves = useMemo(() => {
    if (!dateFrom && !dateTo) return leaves;
    return leaves.filter((r) => {
      if (!r.startDate || !r.endDate) return false;
      const s = r.startDate.slice(0, 10);
      const e = r.endDate.slice(0, 10);
      return (!dateTo || s <= dateTo) && (!dateFrom || e >= dateFrom);
    });
  }, [leaves, dateFrom, dateTo]);

  // ── Stats ─────────────────────────────────────────────────────────────────
  const stats = useMemo(() => {
    const total      = dateFilteredLeaves.length;
    const pending    = dateFilteredLeaves.filter(r => r.status === "pending").length;
    const pendingSec = dateFilteredLeaves.filter(r => r.status === "pending_secondary").length;
    const approved   = dateFilteredLeaves.filter(r => r.status === "approved").length;
    const rejected   = dateFilteredLeaves.filter(r => r.status === "rejected").length;
    const cancelled  = dateFilteredLeaves.filter(r => r.status === "cancelled").length;
    const reverted   = dateFilteredLeaves.filter(r => r.status === "reverted").length;
    const totalDays  = dateFilteredLeaves
      .filter(r => r.status === "approved" && r.startDate && r.endDate)
      .reduce((s, r) => s + daysBetween(r.startDate, r.endDate), 0);
    return { total, pending, pendingSec, approved, rejected, cancelled, reverted, totalDays };
  }, [dateFilteredLeaves]);

  const TABS = [
    { label: "All",           value: "all",               count: stats.total },
    { label: "Pending",       value: "pending",           count: stats.pending },
    { label: "Pending final", value: "pending_secondary", count: stats.pendingSec },
    { label: "Approved",      value: "approved",          count: stats.approved },
    { label: "Rejected",      value: "rejected",          count: stats.rejected },
    { label: "Cancelled",     value: "cancelled",         count: stats.cancelled },
    { label: "Reverted",      value: "reverted",          count: stats.reverted },
  ];

  // ── Table processing ──────────────────────────────────────────────────────
  const filtered = useMemo(() => {
    let list = dateFilteredLeaves;
    if (activeTab !== "all") list = list.filter(r => r.status === activeTab);
    if (search) {
      const q = search.toLowerCase();
      list = list.filter(r =>
        (r.leaveType   ?? "").toLowerCase().includes(q) ||
        (r.leaveReason ?? "").toLowerCase().includes(q) ||
        (r.status      ?? "").toLowerCase().includes(q) ||
        (r.approver?.name ?? "").toLowerCase().includes(q)
      );
    }
    return [...list].sort((a, b) => {
      const av = a[sortKey] ?? "", bv = b[sortKey] ?? "";
      return av > bv ? sortDir : av < bv ? -sortDir : 0;
    });
  }, [dateFilteredLeaves, activeTab, search, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  const paginated  = filtered.slice((currentPage - 1) * PER_PAGE, currentPage * PER_PAGE);

  useEffect(() => { setCurrentPage(1); setSelectedRow(null); }, [activeTab, search, dateFrom, dateTo]);

  function toggleSort(key) {
    if (sortKey === key) setSortDir(d => d * -1);
    else { setSortKey(key); setSortDir(-1); }
    setCurrentPage(1);
  }

  function SortIcon({ col }) {
    if (sortKey !== col) return <ArrowUpDown size={11} style={{ marginLeft: 2, opacity: 0.4 }} />;
    return sortDir === 1
      ? <ChevronUp   size={11} style={{ marginLeft: 2, color: "#f97316" }} />
      : <ChevronDown size={11} style={{ marginLeft: 2, color: "#f97316" }} />;
  }

  function goPage(p)      { setCurrentPage(p); setSelectedRow(null); }
  function selectRow(row) { setSelectedRow(prev => prev?.id === row.id ? null : row); }

  // ── Fetchers ──────────────────────────────────────────────────────────────
  const fetchLeaves = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res  = await fetch(`${API_URL}/api/leaves/my`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? "Failed to fetch leave requests");
      setLeaves(data.data ?? []);
    } catch (e) {
      toast.error(e.message ?? "Failed to fetch leave requests");
    } finally {
      setLoading(false);
    }
  }, [token]);

  // Requester withdraws their own request while still pending/pending_secondary —
  // no balance effects, since deduction only ever happens at approval.
  const handleCancel = async () => {
    if (!selectedRow || !token) return;
    setCancelling(true);
    try {
      const trimmedNote = cancelNote.trim();
      const res  = await fetch(`${API_URL}/api/leaves/${selectedRow.id}/cancel`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          ...(trimmedNote && { "Content-Type": "application/json" }),
        },
        ...(trimmedNote && { body: JSON.stringify({ note: trimmedNote }) }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSelectedRow(null);
        setCancelConfirmOpen(false);
        if (res.status === 409) {
          // Someone in the eligible approver pool already acted — not an error,
          // just stale state. Refresh so the list reflects the real outcome.
          toast("Already handled", {
            description: data.message || "This leave request was already actioned by someone else.",
            icon: <AlertCircle className="h-5 w-5 text-blue-500" />,
            duration: 6000,
          });
          fetchLeaves();
        } else {
          toast.error(data.message || "Failed to cancel leave request");
        }
        return;
      }
      toast.success("Leave request cancelled.");
      setSelectedRow(null);
      setCancelConfirmOpen(false);
      setCancelNote("");
      fetchLeaves();
    } catch (e) {
      toast.error(e.message ?? "Failed to cancel leave request");
    } finally {
      setCancelling(false);
    }
  };

  // Company-wide cutoff periods feed the Date Range filter's quick-select-by-pay-period dropdown.
  const fetchCutoffPeriods = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_URL}/api/cutoff-periods`, { headers: { Authorization: `Bearer ${token}` } });
      const j   = await res.json();
      if (res.ok) setCutoffPeriods((j.data || []).sort((a, b) => new Date(b.periodStart) - new Date(a.periodStart)));
    } catch { /* silent */ }
  }, [token]);

  const handleCutoffSelect = (value) => {
    setSelectedCutoffId(value);
    if (value === "all") return;
    const period = cutoffPeriods.find((p) => periodRangeKey(p) === value);
    if (!period) return;
    const from = period.periodStart.slice(0, 10);
    const to   = period.periodEnd.slice(0, 10);
    setPendingFrom(from);
    setPendingTo(to);
    setDateFrom(from);
    setDateTo(to);
  };

  const anyDateFilterActive = !!dateFrom || !!dateTo;

  const clearDateFilters = () => {
    setSelectedCutoffId("all");
    setDateFrom(""); setDateTo("");
    setPendingFrom(""); setPendingTo("");
  };

  // Single policies fetch — provides both form options AND balance cards
  const fetchPolicies = useCallback(async () => {
    if (!token) return;
    setLoadingPolicies(true);
    try {
      // Fiscal-year lots/expiration only live on /leaves/balances, not /leaves/policies —
      // fetched alongside, and a failure there just hides those details.
      const [res, balRes] = await Promise.all([
        fetch(`${API_URL}/api/leaves/policies`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }),
        fetch(`${API_URL}/api/leaves/balances`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }).catch(() => null),
      ]);
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? "Failed to fetch policies");
      setPolicies(Array.isArray(data.data) ? data.data : []);
      const balData = balRes?.ok ? await balRes.json().catch(() => null) : null;
      const details = {};
      (Array.isArray(balData?.data) ? balData.data : []).forEach((b) => {
        details[b.policyId] = {
          expired:        Number(b.expired || 0),
          creditLots:     Array.isArray(b.creditLots) ? b.creditLots : [],
          nextExpiration: b.nextExpiration || null,
        };
      });
      setCreditDetails(details);
    } catch {
      toast.error("Failed to load leave policies");
    } finally {
      setLoadingPolicies(false);
    }
  }, [token]);

  // Load approvers when modal opens; policies are already loaded from mount
  useEffect(() => {
    if (!token || !modalOpen) return;
    const load = async () => {
      setLoadingApprovers(true);
      try {
        const res  = await fetch(`${API_URL}/api/leaves/approvers`, { headers: { Authorization: `Bearer ${token}` } });
        const data = await res.json();
        if (res.ok) {
          const toLabel = a => ({ ...a, label: a.email ?? a.username ?? a.name ?? `User ${a.id}` });
          setSupervisors((data.data?.supervisors || []).map(toLabel));
          setApprovers((data.data?.approvers || []).map(toLabel));
        } else {
          toast.error("Failed to load approvers");
        }
      } catch {
        toast.error("Failed to load approvers");
      } finally {
        setLoadingApprovers(false);
      }
    };
    // Re-fetch policies for fresh balanceHours when modal opens
    fetchPolicies();
    load();
  }, [token, modalOpen, fetchPolicies]);

  // Fetch affected schedules when both dates are valid (debounced 500ms)
  useEffect(() => {
    if (scheduleTimerRef.current) clearTimeout(scheduleTimerRef.current);

    if (!token || !startDate || !endDate || new Date(startDate) > new Date(endDate)) {
      setAffectedSchedules([]);
      setPunchOverlaps([]);
      setPreviewDays(null); setPreviewTotal(null); setPreviewRefused([]);
      setLoadingSchedules(false);
      return;
    }

    setLoadingSchedules(true);
    scheduleTimerRef.current = setTimeout(async () => {
      try {
        const res  = await fetch(
          `${API_URL}/api/leaves/affected-schedules?startDate=${startDate}&endDate=${endDate}&fromTime=${startTime}&toTime=${endTime}&includeWeekends=${includeWeekends}${excludedKey ? `&excludedShiftIds=${encodeURIComponent(excludedKey)}` : ""}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        const data = await res.json();
        setAffectedSchedules(Array.isArray(data.data) ? data.data : []);
        setPunchOverlaps(Array.isArray(data.punchOverlaps) ? data.punchOverlaps : []);
        // BB-168: per-day plan (absent on an older server → old shift list)
        // (an empty list means the plan failed on the server: same fallback)
        setPreviewDays(Array.isArray(data.days) && data.days.length > 0 ? data.days : null);
        setPreviewTotal(typeof data.totalHours === "number" ? data.totalHours : null);
        setPreviewRefused(Array.isArray(data.refusedDays) ? data.refusedDays.map(dayDateOf).filter(Boolean) : []);
      } catch {
        setAffectedSchedules([]);
        setPunchOverlaps([]);
        setPreviewDays(null); setPreviewTotal(null); setPreviewRefused([]);
      } finally {
        setLoadingSchedules(false);
      }
    }, 500);

    return () => { if (scheduleTimerRef.current) clearTimeout(scheduleTimerRef.current); };
  }, [token, startDate, endDate, startTime, endTime, includeWeekends, excludedKey]);

  // BB-054: reconcile shift-selection state against whatever the latest
  // affected-schedules fetch returned — new real shifts default to selected
  // (preserves today's "everything counts" behavior), stale ids drop out.
  useEffect(() => {
    setShiftSelection(prev => {
      const next = {};
      affectedSchedules.filter(s => s.userShiftId).forEach(s => {
        next[s.userShiftId] = prev[s.userShiftId] ?? true;
      });
      return next;
    });
  }, [affectedSchedules]);

  // BB-124: a submit refusal is about the exact dates/times/shifts that were
  // sent — drop it as soon as any of those change.
  useEffect(() => {
    setSubmitConflicts([]);
    setSubmitRefusal(null);
  }, [startDate, endDate, startTime, endTime, includeWeekends, shiftSelection]);

  useEffect(() => { fetchLeaves(); fetchPolicies(); fetchCutoffPeriods(); }, [fetchLeaves, fetchPolicies, fetchCutoffPeriods]);

  // Day list of the selected request: the actual paid/unpaid outcome once decided, or (BB-168)
  // what the leave would cover while it's pending
  useEffect(() => {
    setDayBreakdown([]);
    setDayPreview(null);
    if (!token || !selectedRow || !["pending", "pending_secondary", "approved", "rejected", "reverted"].includes(selectedRow.status)) {
      setDayBreakdownLoading(false);
      return undefined;
    }
    let cancelled = false; // another request picked meanwhile: drop this answer
    setDayBreakdownLoading(true);
    fetch(`${API_URL}/api/leaves/${selectedRow.id}/days`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.ok ? r.json() : Promise.reject())
      .then(data => {
        if (cancelled) return;
        setDayBreakdown(Array.isArray(data.data) ? data.data : []);
        setDayPreview(data.preview ? { totalHours: data.totalHours } : null);
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setDayBreakdownLoading(false); });
    return () => { cancelled = true; };
  }, [token, selectedRow]);

  useEffect(() => {
    const h = () => fetchPolicies();
    socketService.on("leaveBalanceUpdated", h);
    return () => socketService.off("leaveBalanceUpdated", h);
  }, [fetchPolicies]);

  function resetForm() {
    setLeaveType(""); setApproverId(""); setReason(""); setPayMode("paid");
    setStartDate(""); setStartTime("08:00");
    setEndDate("");   setEndTime("17:00");
    setAffectedSchedules([]); setLoadingSchedules(false);
    setShiftSelection({}); setIncludeWeekends(true);
    setPunchOverlaps([]); setSubmitConflicts([]);
    setPreviewDays(null); setPreviewTotal(null); setPreviewRefused([]); setSubmitRefusal(null);
    setErrors({});
    if (scheduleTimerRef.current) clearTimeout(scheduleTimerRef.current);
  }

  async function handleSubmit() {
    const errs = {};
    if (!leaveType)  errs.leaveType  = "Leave type is required";
    if (!approverId) errs.approverId = "Approver is required";
    if (!startDate)  errs.startDate  = "Start date is required";
    else if (noticeBlocked) errs.startDate = noticeText; // BB-160 (punched days exempt, BB-168)
    if (!endDate)    errs.endDate    = "End date is required";
    if (startDate && endDate && new Date(startDate) > new Date(endDate))
      errs.endDate = "End date must be after start date";
    if (!reason || reason.trim().length < 10)
      errs.reason = `Reason is required and must be at least 10 characters (${reason.trim().length}/10)`;
    if (Object.keys(errs).length) { setErrors(errs); return; }

    // Duplicate check — block if an active request overlaps the chosen date range
    const newStart = new Date(startDate);
    const newEnd   = new Date(endDate);
    const conflict = leaves.find(r => {
      if (!["pending", "pending_secondary", "approved"].includes(r.status)) return false;
      const s = new Date(r.startDate.slice(0, 10));
      const e = new Date(r.endDate.slice(0, 10));
      return newStart <= e && s <= newEnd;
    });
    if (conflict) {
      const s = toLocalDate(conflict.startDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
      const e = toLocalDate(conflict.endDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
      toast.error(`You already have a ${conflict.status === "approved" ? "approved" : "pending"} leave request for ${s} – ${e}. Please choose a different date range.`);
      return;
    }

    const fromDate = startDate;
    const toDate   = endDate;

    setSubmitting(true);
    try {
      const res = await fetch(`${API_URL}/api/leaves/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          type: leaveType,
          approverId,
          leaveReason: reason,
          fromDate,
          toDate,
          isPaid: resolvedIsPaid,
          ...(affectedShiftIds.length > 0 ? { affectedShiftIds } : {}),
          ...(excludedShiftIds.length > 0 ? { excludedShiftIds } : {}),
          includeWeekends,
          fromTime: startTime,
          toTime: endTime,
        }),
      });
      const data = await res.json();
      // BB-124: leave overlaps a punch — keep the form open and list the days
      // BB-160: leave notice rule — keep the form, move From to the earliest allowed date
      if (data.code === "LEAVE_NOTICE_REQUIRED") {
        if (data.earliestDate) {
          setStartDate(data.earliestDate);
          if (endDate && endDate < data.earliestDate) setEndDate(data.earliestDate);
        }
        setErrors((er) => ({ ...er, startDate: data.message }));
        toast.error(data.message ?? "Leave must be filed further ahead.");
        return;
      }
      // BB-168: a day fully worked / still clocked in, or nothing to charge — keep the form open
      if (["LEAVE_DAY_WORKED", "LEAVE_DAY_CLOCKED_IN", "LEAVE_NO_HOURS"].includes(data.code)) {
        setSubmitRefusal({
          code: data.code,
          message: data.message || "Some days can't be taken as leave.",
          dates: data.code === "LEAVE_NO_HOURS" ? [] : (Array.isArray(data.days) ? data.days.map(dayDateOf).filter(Boolean) : []),
        });
        toast.error(data.message ?? "Some days can't be taken as leave.");
        return;
      }
      if (res.status === 409 && data.code === "LEAVE_OVERLAPS_PUNCH") {
        setSubmitConflicts(Array.isArray(data.conflicts) ? data.conflicts : []);
        toast.error(data.message ?? "This leave overlaps time you already punched.");
        return;
      }
      if (!res.ok) throw new Error(data.message ?? "Failed to submit");
      toast.success("Leave request submitted successfully!");
      setModalOpen(false); resetForm(); fetchLeaves(); fetchPolicies();
    } catch (e) {
      toast.error(e.message ?? "Failed to submit leave request");
    } finally {
      setSubmitting(false);
    }
  }

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: 20 }}>

      {/* PAGE HEADER */}
      <div style={{ ...BOX, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, padding: "14px 16px" }}>
        <div>
          <div style={{ fontSize: 22, fontWeight: 500, display: "flex", alignItems: "center", gap: 8 }}>
            <Calendar size={20} color="#f97316" />
            Leave requests
          </div>
          <div style={{ fontSize: 13, color: "#888", marginTop: 3 }}>Submit and track your leave requests</div>
        </div>
        <Button
          onClick={() => setModalOpen(true)}
          className="h-8 text-xs rounded-lg bg-orange-500 hover:bg-orange-600 text-white px-3 gap-1.5"
        >
          <Plus className="h-3.5 w-3.5" /> New request
        </Button>
      </div>

      {/* METRIC CARDS */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {[
          { label: "Total requests", value: stats.total,    icon: <FileText     size={13} color="#f97316" />, sub: "across date range",   valColor: undefined },
          { label: "Pending",        value: stats.pending,  icon: <Clock        size={13} color="#633806" />, sub: "awaiting review",     valColor: "#633806" },
          { label: "Approved",       value: stats.approved, icon: <CheckCircle2 size={13} color="#3b6d11" />, sub: "confirmed requests",  valColor: "#3b6d11" },
          { label: "Days taken",     value: stats.totalDays,icon: <TrendingUp   size={13} color="#3C3489" />, sub: "from approved leave", valColor: "#3C3489" },
        ].map(c => (
          <div key={c.label} style={{ ...BOX, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ fontSize: 11, color: "#888", display: "flex", alignItems: "center", gap: 5 }}>{c.icon} {c.label}</div>
            <div style={{ fontSize: 22, fontWeight: 500, lineHeight: 1, color: c.valColor ?? "#1a1a1a" }}>{c.value}</div>
            <div style={{ fontSize: 11, color: "#bbb", marginTop: 1 }}>{c.sub}</div>
          </div>
        ))}
      </div>

      {/* LEAVE BALANCES — driven by policies.balanceHours */}
      <div style={BOX}>
        <div style={{ display: "flex", alignItems: "center", gap: 7, padding: "12px 16px", borderBottom: "0.5px solid #e5e5e5", fontSize: 14, fontWeight: 500 }}>
          <Briefcase size={15} color="#f97316" />
          Leave balances
          {loadingPolicies && <Loader2 size={13} className="animate-spin" style={{ color: "#f97316", marginLeft: "auto" }} />}
        </div>
        {!loadingPolicies && policies.length === 0 ? (
          <div style={{ padding: "24px 16px", textAlign: "center", color: "#888", fontSize: 13 }}>
            No leave balances available. Contact your HR department.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2" style={{ padding: "12px 16px" }}>
            {policies.map((p, i) => {
              const Icon = LEAVE_ICONS[p.leaveType] ?? Calendar;
              const credit = creditDetails[p.id];
              // nextExpiration is only sent while expiration is on (and lots exist).
              const expirationOn = Boolean(credit?.nextExpiration);
              return (
                <div key={i} style={{ background: "#fafaf9", border: "0.5px solid #e5e5e5", borderRadius: 8, padding: "10px 12px" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <Icon size={15} color="#f97316" />
                      <span style={{ fontSize: 12, fontWeight: 500 }}>{p.leaveType}</span>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontSize: 18, fontWeight: 500, color: "#f97316", lineHeight: 1 }}>{Number(p.balanceHours) || 0}h</div>
                      <div style={{ fontSize: 11, color: "#bbb", marginTop: 1 }}>available</div>
                    </div>
                  </div>
                  {credit?.nextExpiration && (
                    <div style={{ marginTop: 8, fontSize: 11, fontWeight: 500, color: "#b45309", background: "#fffbeb", border: "0.5px solid #fde68a", borderRadius: 6, padding: "4px 8px" }}>
                      {credit.nextExpiration.hours}h expire on {fmtFullDate(credit.nextExpiration.date)}
                    </div>
                  )}
                  {credit?.creditLots.length > 0 && (
                    <div style={{ marginTop: 8, borderTop: "0.5px solid #e5e5e5", paddingTop: 6 }}>
                      {credit.creditLots.map((lot) => (
                        <div key={lot.fiscalYear} style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "#888", lineHeight: 1.7 }}>
                          <span>{lot.label}</span>
                          <span>
                            {lot.remainingHours}h
                            {expirationOn && <span style={{ color: "#bbb" }}> · until {fmtFullDate(lot.expiresOn)}</span>}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {credit?.expired > 0 && (
                    <div style={{ marginTop: 4, fontSize: 11, color: "#bbb" }}>{credit.expired}h expired to date</div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* HISTORY TABLE */}
      <div style={BOX}>

        {/* Toolbar */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 16px", borderBottom: "0.5px solid #e5e5e5", flexWrap: "wrap", gap: 8 }}>
          <div style={{ fontSize: 14, fontWeight: 500, display: "flex", alignItems: "center", gap: 7 }}>
            <FileText size={15} color="#f97316" />
            Leave requests history
          </div>
          <div style={{ fontSize: 12, color: "#888" }}>{dateFilteredLeaves.length} of {leaves.length}</div>
        </div>

        {/* Date range filter */}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, padding: "10px 16px", borderBottom: "0.5px solid #e5e5e5" }}>
          <CutoffDateRangeFilter
            mode="picker"
            size="compact"
            cutoffPeriods={cutoffPeriods}
            selectedCutoffId={selectedCutoffId}
            onSelectCutoff={handleCutoffSelect}
          />
          <CutoffDateRangeFilter
            mode="range"
            size="compact"
            from={pendingFrom}
            to={pendingTo}
            onFromChange={(v) => { setPendingFrom(v); setSelectedCutoffId("all"); }}
            onToChange={(v) => { setPendingTo(v); setSelectedCutoffId("all"); }}
            onApply={() => { setDateFrom(pendingFrom); setDateTo(pendingTo); }}
            isDirty={pendingFrom !== dateFrom || pendingTo !== dateTo}
          />
          {anyDateFilterActive && (
            <button
              onClick={clearDateFilters}
              style={{ fontSize: 11, color: "#f97316", fontWeight: 500, background: "none", border: "0.5px solid #f97316", borderRadius: 8, padding: "5px 10px", cursor: "pointer", fontFamily: "inherit" }}
            >
              Clear
            </button>
          )}
        </div>

        {/* Search */}
        <div style={{ padding: "10px 16px", borderBottom: "0.5px solid #e5e5e5" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, height: 32, border: "0.5px solid #d0d0d0", borderRadius: 8, padding: "0 10px", background: "#fff", maxWidth: 320 }}>
            <Search size={13} color="#bbb" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by leave type, reason, or status…"
              style={{ border: "none", outline: "none", fontSize: 12, color: "#1a1a1a", background: "transparent", width: "100%" }}
            />
          </div>
        </div>

        {/* Tabs */}
        <div style={{ display: "flex", padding: "0 16px", borderBottom: "0.5px solid #e5e5e5", overflowX: "auto" }}>
          {TABS.map(t => {
            const active = activeTab === t.value;
            return (
              <button
                key={t.value}
                onClick={() => setActiveTab(t.value)}
                style={{ display: "flex", alignItems: "center", gap: 5, padding: "8px 10px", fontSize: 12, fontWeight: 500, cursor: "pointer", color: active ? "#f97316" : "#888", background: "none", border: "none", borderBottom: active ? "2px solid #f97316" : "2px solid transparent", whiteSpace: "nowrap", marginBottom: -0.5 }}
              >
                {t.label}
                <span style={{ fontSize: 11, borderRadius: 20, padding: "1px 6px", fontWeight: 400, background: active ? "#faeeda" : "#f5f5f3", color: active ? "#633806" : "#888" }}>
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Table + Side panel */}
        <div style={{ display: "flex" }}>
          <div style={{ flex: 1, overflowX: "auto", minWidth: 0 }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  {[
                    { label: "Leave type", key: "leaveType", w: "auto", align: "left"   },
                    { label: "Date range", key: "startDate", w: "auto", align: "left"   },
                    { label: "Status",     key: "status",    w: "1%",   align: "center" },
                    { label: "Submitted",  key: "createdAt", w: "1%",   align: "right"  },
                  ].map(col => (
                    <th
                      key={col.key}
                      onClick={() => toggleSort(col.key)}
                      style={{ width: col.w, fontSize: 11, fontWeight: 500, color: "#888", textAlign: col.align, padding: "8px 12px", borderBottom: "0.5px solid #e5e5e5", background: "#fafaf9", whiteSpace: "nowrap", cursor: "pointer", userSelect: "none" }}
                    >
                      {col.label} <SortIcon col={col.key} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={4} style={{ padding: "48px 16px", textAlign: "center" }}>
                      <Loader2 size={24} className="animate-spin mx-auto" style={{ color: "#f97316" }} />
                    </td>
                  </tr>
                ) : paginated.length === 0 ? (
                  <tr>
                    <td colSpan={4}>
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", padding: "48px 16px", gap: 8 }}>
                        <div style={{ width: 34, height: 34, borderRadius: "50%", background: "#f5f5f3", display: "flex", alignItems: "center", justifyContent: "center" }}>
                          <Search size={16} color="#bbb" />
                        </div>
                        <div style={{ fontSize: 13, color: "#888" }}>No records found</div>
                      </div>
                    </td>
                  </tr>
                ) : paginated.map(row => {
                  const Icon     = LEAVE_ICONS[row.leaveType] ?? Calendar;
                  const days     = row.startDate && row.endDate ? daysBetween(row.startDate, row.endDate) : null;
                  const selected = selectedRow?.id === row.id;
                  return (
                    <tr
                      key={row.id}
                      onClick={() => selectRow(row)}
                      style={{ borderBottom: "0.5px solid #e5e5e5", cursor: "pointer", background: selected ? "#fff7f0" : undefined, borderLeft: selected ? "2px solid #f97316" : "2px solid transparent" }}
                    >
                      <td style={{ padding: "8px 12px", verticalAlign: "middle" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                          <div style={{ width: 26, height: 26, borderRadius: "50%", background: "#f5f5f3", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, color: "#f97316" }}>
                            <Icon size={13} />
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            <span style={{ fontSize: 13, fontWeight: 500 }}>{row.leaveType}</span>
                            <PayPill leave={row} />
                          </div>
                        </div>
                      </td>
                      <td style={{ padding: "8px 12px", verticalAlign: "middle", whiteSpace: "nowrap" }}>
                        {row.startDate ? (
                          <>
                            <div style={{ fontSize: 12, fontWeight: 500 }}>{fmtDate(row.startDate)} – {fmtDate(row.endDate)}</div>
                            {days && <div style={{ fontSize: 11, color: "#f97316", marginTop: 1 }}>{days} day{days === 1 ? "" : "s"}</div>}
                          </>
                        ) : "—"}
                      </td>
                      <td style={{ padding: "8px 12px", verticalAlign: "middle", textAlign: "center" }}>
                        <div style={{ display: "inline-flex", flexDirection: "column", alignItems: "center", gap: 3 }}>
                          <StatusPill status={row.status} />
                          {isPartlyReverted(row) && <PartlyRevertedTag />}
                        </div>
                      </td>
                      <td style={{ padding: "8px 12px", verticalAlign: "middle", textAlign: "right", whiteSpace: "nowrap" }}>
                        <span style={{ fontSize: 12, color: "#888" }}>
                          {row.createdAt ? fmtSubmitted(row.createdAt) : "—"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* SIDE PANEL */}
          {selectedRow && (
            <div style={{ width: 272, minWidth: 272, borderLeft: "0.5px solid #e5e5e5", display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 14px", borderBottom: "0.5px solid #e5e5e5" }}>
                <span style={{ fontWeight: 500, fontSize: 13 }}>Request details</span>
                <button onClick={() => setSelectedRow(null)} style={{ background: "none", border: "none", cursor: "pointer", color: "#aaa", display: "flex", alignItems: "center", padding: 2, borderRadius: 8 }}>
                  <X size={15} />
                </button>
              </div>
              <div style={{ padding: 14, flex: 1, overflowY: "auto" }}>
                <div style={{ fontSize: 15, fontWeight: 500, marginBottom: 5 }}>{selectedRow.leaveType}</div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 2 }}>
                  <StatusPill status={selectedRow.status} />
                  {isPartlyReverted(selectedRow) && <PartlyRevertedTag />}
                  <PayPill leave={selectedRow} />
                </div>

                <div style={SEC_LBL}>Leave period</div>
                {[
                  ["From", selectedRow.startDate ? fmtDate(selectedRow.startDate) : "—"],
                  ["To",   selectedRow.endDate   ? fmtDate(selectedRow.endDate)   : "—"],
                ].map(([k, v]) => (
                  <div key={k} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6, gap: 8 }}>
                    <span style={{ fontSize: 12, color: "#888", flexShrink: 0 }}>{k}</span>
                    <span style={{ fontSize: 12, fontWeight: 500, textAlign: "right" }}>{v}</span>
                  </div>
                ))}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6, gap: 8 }}>
                  <span style={{ fontSize: 12, color: "#888", flexShrink: 0 }}>Duration</span>
                  <span style={{ fontSize: 12, fontWeight: 500, textAlign: "right", color: "#f97316" }}>
                    {selectedRow.startDate && selectedRow.endDate
                      ? (() => { const d = daysBetween(selectedRow.startDate, selectedRow.endDate); return `${d} day${d === 1 ? "" : "s"}`; })()
                      : "—"}
                  </span>
                </div>

                {(dayBreakdownLoading || dayBreakdown.length > 0) && (
                  <>
                    <div style={SEC_LBL}>{["pending", "pending_secondary"].includes(selectedRow.status) ? "What this leave covers" : "Actual day-by-day outcome"}</div>
                    {dayBreakdownLoading ? (
                      <div style={{ fontSize: 11, color: "#bbb", display: "flex", alignItems: "center", gap: 5, marginBottom: 6 }}>
                        <Loader2 size={11} className="animate-spin" /> Loading…
                      </div>
                    ) : (
                      <>
                      {/* BB-124 (added task): same times every day → shown once here */}
                      {dayShared && <div style={{ fontSize: 10, color: "#999", marginBottom: 4 }}>Every day: {dayShared}</div>}
                      <div style={{ border: "0.5px solid #e5e5e5", borderRadius: 8, overflow: "hidden", marginBottom: 6 }}>
                        <div style={{ maxHeight: 140, overflowY: "auto" }}>
                          {/* BB-045: a day split by proration has two entries sharing the
                              same date (one paid, one unpaid) — group by date so a split
                              day renders as one row with both badges, not two colliding rows. */}
                          {(() => {
                            const grouped = dayGroups;
                            return grouped.map((entries, i) => {
                              return (
                              <div key={entries[0].date} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "6px 10px", borderBottom: i < grouped.length - 1 ? "0.5px solid #f0f0ee" : "none" }}>
                                <div style={{ minWidth: 0, display: "flex", flexDirection: "column" }}>
                                  <span style={{ fontSize: 11, color: "#555" }}>{fmtDate(entries[0].date)}</span>
                                  {/* BB-124 (added task): times + hover detail, when days differ */}
                                  {!dayShared && <LeaveWindowsHint windows={entries[0].windows} companyTz={companyTz} />}
                                  {/* BB-168: the part of the day that was worked (sent for pending requests) */}
                                  {entries[0].punches?.length > 0 && (
                                    <span className="text-[10px] text-neutral-400">worked {workedText(entries[0].punches)}</span>
                                  )}
                                  {/* BB-168: a punch was honored and the day cut down to the time not worked */}
                                  {entries.some((d) => d.shortened) && (
                                    <span className="text-[10px] text-neutral-400" title="You worked part of this day, so the leave covers only the rest of your shift. The difference went back to your balance.">
                                      Shortened{entries.find((d) => d.shortened)?.originalHours != null ? ` from ${fmtHrs(entries.find((d) => d.shortened).originalHours)}` : ""} · you worked part of the day
                                    </span>
                                  )}
                                </div>
                                <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                                  {entries.map((d, j) => (
                                    <React.Fragment key={j}>
                                      <span style={{ fontSize: 11, color: "#bbb", textDecoration: d.reverted ? "line-through" : undefined }}>{d.hours}h</span>
                                      {d.reverted ? (
                                        // BB-125: day was punched and the punch honored — hours returned
                                        <span title={REVERT_EXPLANATION} style={{
                                          fontSize: 10, fontWeight: 500, padding: "2px 7px", borderRadius: 20,
                                          background: "#eef2f6", color: "#475569", cursor: "help",
                                        }}>
                                          Reverted
                                        </span>
                                      ) : d.isPaid == null ? null : ( // paid/unpaid is decided at approval
                                        <span style={{
                                          fontSize: 10, fontWeight: 500, padding: "2px 7px", borderRadius: 20,
                                          background: d.isPaid ? "#eaf3de" : "#faeeda",
                                          color:      d.isPaid ? "#3b6d11" : "#633806",
                                        }}>
                                          {d.isPaid ? "Paid" : "Unpaid"}
                                        </span>
                                      )}
                                    </React.Fragment>
                                  ))}
                                </div>
                              </div>
                              );
                            });
                          })()}
                        </div>
                      </div>
                      {dayPreview?.totalHours != null && (
                        <div className="flex items-center justify-between text-[11px] text-neutral-500 mb-1.5">
                          <span>Total leave</span>
                          <span className="font-medium text-orange-600">{fmtHrs(dayPreview.totalHours)}</span>
                        </div>
                      )}
                      </>
                    )}
                  </>
                )}

                <div style={SEC_LBL}>Assigned approver</div>
                {[
                  ["Name",  selectedRow.approver?.name ?? selectedRow.approver?.email ?? "Not assigned"],
                  ["Email", selectedRow.approver?.email ?? "—"],
                ].map(([k, v]) => (
                  <div key={k} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6, gap: 8 }}>
                    <span style={{ fontSize: 12, color: "#888", flexShrink: 0 }}>{k}</span>
                    <span style={{ fontSize: k === "Email" ? 11 : 12, fontWeight: 500, textAlign: "right" }}>{v}</span>
                  </div>
                ))}

                {/* Any eligible admin/dept supervisor can act, not just the assigned
                    approver above — these two sections show who actually did. */}
                {selectedRow.escalatedBy && (
                  <>
                    <div style={SEC_LBL}>Escalated by</div>
                    {[
                      ["Name",  selectedRow.escalatedBy.name ?? selectedRow.escalatedBy.email ?? "—"],
                      ["Email", selectedRow.escalatedBy.email ?? "—"],
                    ].map(([k, v]) => (
                      <div key={k} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6, gap: 8 }}>
                        <span style={{ fontSize: 12, color: "#888", flexShrink: 0 }}>{k}</span>
                        <span style={{ fontSize: k === "Email" ? 11 : 12, fontWeight: 500, textAlign: "right" }}>{v}</span>
                      </div>
                    ))}
                  </>
                )}

                {["approved", "rejected", "reverted"].includes(selectedRow.status) && (
                  <>
                    <div style={SEC_LBL}>Decided by</div>
                    {[
                      ["Name",  selectedRow.decidedBy?.name ?? selectedRow.decidedBy?.email ?? "Not recorded"],
                      ["Email", selectedRow.decidedBy?.email ?? "—"],
                    ].map(([k, v]) => (
                      <div key={k} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6, gap: 8 }}>
                        <span style={{ fontSize: 12, color: "#888", flexShrink: 0 }}>{k}</span>
                        <span style={{ fontSize: k === "Email" ? 11 : 12, fontWeight: 500, textAlign: "right" }}>{v}</span>
                      </div>
                    ))}
                  </>
                )}

                <div style={SEC_LBL}>Request info</div>
                {[
                  ["Submitted", selectedRow.createdAt ? fmtSubmitted(selectedRow.createdAt) : "—"],
                  ...(selectedRow.status === "cancelled" && selectedRow.cancelledAt
                    ? [["Cancelled", fmtSubmitted(selectedRow.cancelledAt)]]
                    : []),
                  // BB-125: one or more days were punched and the punch honored
                  ...(selectedRow.reversion
                    ? [
                        ["Reverted", `${selectedRow.reversion.revertedAt ? fmtSubmitted(selectedRow.reversion.revertedAt) : "—"} · ${
                          selectedRow.reversion.automatic
                            ? "Automatically (company setting)"
                            : `by ${selectedRow.reversion.performedBy?.name || "an admin"}`
                        }`],
                        ["Days reverted", (selectedRow.reversion.dates || []).join(", ") || "—"],
                        ["Hours returned", `${selectedRow.reversion.returnedHours ?? 0}h`],
                      ]
                    : []),
                ].map(([k, v]) => (
                  <div key={k} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6, gap: 8 }}>
                    <span style={{ fontSize: 12, color: "#888", flexShrink: 0 }}>{k}</span>
                    <span style={{ fontSize: 12, fontWeight: 500, textAlign: "right" }}>{v}</span>
                  </div>
                ))}
                {selectedRow.reversion && (
                  <div style={{ fontSize: 11, color: "#888", lineHeight: 1.45, marginBottom: 8 }}>
                    {REVERT_EXPLANATION}
                  </div>
                )}
                <div style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 6 }}>
                  <span style={{ fontSize: 12, color: "#888" }}>Reason</span>
                  <div style={{ background: "#fafaf9", border: "0.5px solid #e5e5e5", borderRadius: 8, padding: "8px 10px", fontSize: 12, color: "#888" }}>
                    {selectedRow.leaveReason ?? "No reason provided"}
                  </div>
                </div>

                {/* approverComments holds either the direct decision's comment, or (if
                    escalated) the first reviewer's escalation note — secondaryApproverComments
                    only exists when a second reviewer made the final call. */}
                {selectedRow.approverComments && selectedRow.escalatedBy && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 8 }}>
                    <span style={{ fontSize: 12, color: "#888" }}>Escalation note</span>
                    <div style={{ background: "#fafaf9", border: "0.5px solid #e5e5e5", borderRadius: 8, padding: "8px 10px", fontSize: 12, color: "#666" }}>
                      {selectedRow.approverComments}
                    </div>
                  </div>
                )}

                {(() => {
                  const finalComment = selectedRow.escalatedBy ? selectedRow.secondaryApproverComments : selectedRow.approverComments;
                  if (!finalComment || !["approved", "rejected", "reverted"].includes(selectedRow.status)) return null;
                  const isRejected = selectedRow.status === "rejected";
                  return (
                    <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 8 }}>
                      <span style={{ fontSize: 12, color: isRejected ? "#791f1f" : "#3b6d11" }}>
                        {isRejected ? "Rejection comment" : "Approval comment"}
                      </span>
                      <div style={{
                        background: isRejected ? "#fcebeb" : "#eaf3de",
                        border: `0.5px solid ${isRejected ? "#f09595" : "#97c459"}`,
                        borderRadius: 8, padding: "8px 10px", fontSize: 12,
                        color: isRejected ? "#791f1f" : "#3b6d11",
                      }}>
                        {finalComment}
                      </div>
                    </div>
                  );
                })()}

                <div style={{ height: 0.5, background: "#e5e5e5", margin: "8px 0" }} />
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                  <span style={{ fontSize: 11, color: "#bbb", flexShrink: 0 }}>Request ID</span>
                  <span style={{ fontSize: 11, fontFamily: "ui-monospace, monospace", color: "#888", textAlign: "right", wordBreak: "break-all" }}>
                    {selectedRow.id}
                  </span>
                </div>
              </div>

              {["pending", "pending_secondary"].includes(selectedRow.status) && (
                <div style={{ padding: 12, borderTop: "0.5px solid #e5e5e5" }}>
                  <button
                    onClick={() => setCancelConfirmOpen(true)}
                    disabled={cancelling}
                    style={{
                      width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
                      fontSize: 12, fontWeight: 500, color: "#791f1f", background: "#fcebeb",
                      border: "0.5px solid #f09595", borderRadius: 8, padding: "8px 10px",
                      cursor: cancelling ? "default" : "pointer", opacity: cancelling ? 0.6 : 1, fontFamily: "inherit",
                    }}
                  >
                    {cancelling ? <Loader2 size={13} className="animate-spin" /> : <X size={13} />}
                    {cancelling ? "Cancelling…" : "Cancel request"}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Pagination footer */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 16px", borderTop: "0.5px solid #e5e5e5", background: "#fafaf9", flexWrap: "wrap", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
            <button disabled={currentPage === 1} onClick={() => goPage(1)} style={{ border: "0.5px solid #e5e5e5", background: "#fff", color: "#888", borderRadius: 8, padding: "4px 9px", fontSize: 12, cursor: currentPage === 1 ? "default" : "pointer", display: "flex", alignItems: "center", gap: 3, opacity: currentPage === 1 ? 0.4 : 1, fontFamily: "inherit" }}>
              <ChevronsLeft size={12} /> First
            </button>
            {Array.from({ length: totalPages }, (_, i) => i + 1).map(p => (
              <button key={p} onClick={() => goPage(p)} style={{ border: `0.5px solid ${currentPage === p ? "#f97316" : "#e5e5e5"}`, background: currentPage === p ? "#f97316" : "#fff", color: currentPage === p ? "#fff" : "#888", borderRadius: 8, padding: "4px 9px", fontSize: 12, cursor: "pointer", fontWeight: currentPage === p ? 500 : 400, fontFamily: "inherit" }}>
                {p}
              </button>
            ))}
            <button disabled={currentPage === totalPages} onClick={() => goPage(totalPages)} style={{ border: "0.5px solid #e5e5e5", background: "#fff", color: "#888", borderRadius: 8, padding: "4px 9px", fontSize: 12, cursor: currentPage === totalPages ? "default" : "pointer", display: "flex", alignItems: "center", gap: 3, opacity: currentPage === totalPages ? 0.4 : 1, fontFamily: "inherit" }}>
              Last <ChevronsRight size={12} />
            </button>
          </div>
          <span style={{ fontSize: 12, color: "#888" }}>
            Page {currentPage} of {totalPages} · {filtered.length} records
          </span>
        </div>
      </div>

      {/* NEW REQUEST MODAL */}
      <Dialog open={modalOpen} onOpenChange={open => { if (!open) { setModalOpen(false); resetForm(); } else setModalOpen(true); }}>
        <DialogContent className="sm:max-w-[500px] p-0 gap-0 overflow-hidden" style={{ borderRadius: 12, border: "0.5px solid #e5e5e5" }}>
          <VisuallyHidden><DialogTitle>New leave request</DialogTitle></VisuallyHidden>

          {/* Header */}
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 16px", borderBottom: "0.5px solid #e5e5e5", flexShrink: 0 }}>
            <div style={{ fontSize: 15, fontWeight: 500, display: "flex", alignItems: "center", gap: 7 }}>
              <CalendarPlus size={15} color="#f97316" />
              New leave request
            </div>
          </div>

          {/* Body */}
          <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14, overflowY: "auto", maxHeight: "72vh" }}>

            {/* Leave type + Approver */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">

              {/* Leave type */}
              <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                <div style={FIELD_LABEL}>
                  <FileText size={12} /> Leave type <span style={{ color: "#f97316" }}>*</span>
                </div>
                <Select value={leaveType} onValueChange={v => { setLeaveType(v); setErrors(e => ({ ...e, leaveType: undefined })); }} disabled={loadingPolicies}>
                  <SelectTrigger className={`h-[34px] text-xs rounded-lg border-[0.5px] ${errors.leaveType ? "border-red-500" : "border-[#d0d0d0]"}`}>
                    <SelectValue placeholder={loadingPolicies ? "Loading…" : "Select leave type…"} />
                    {loadingPolicies && <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-500 ml-auto" />}
                  </SelectTrigger>
                  <SelectContent>
                    {loadingPolicies ? (
                      <div className="flex items-center justify-center py-3 gap-2 text-xs text-muted-foreground">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-500" /> Loading…
                      </div>
                    ) : policies.length === 0 ? (
                      <div className="text-xs text-muted-foreground py-3 text-center">No leave types available</div>
                    ) : policies.map(p => (
                      <SelectItem key={p.leaveType} value={p.leaveType} className="text-xs">{p.leaveType}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.leaveType && (
                  <p style={{ fontSize: 11, color: "#ef4444", display: "flex", alignItems: "center", gap: 3 }}>
                    <AlertCircle size={11} />{errors.leaveType}
                  </p>
                )}
              </div>

              {/* Approver */}
              <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                <div style={FIELD_LABEL}>
                  <User size={12} /> Approver <span style={{ color: "#f97316" }}>*</span>
                </div>
                <Select value={approverId} onValueChange={v => { setApproverId(v); setErrors(e => ({ ...e, approverId: undefined })); }} disabled={loadingApprovers}>
                  <SelectTrigger className={`h-[34px] text-xs rounded-lg border-[0.5px] ${errors.approverId ? "border-red-500" : "border-[#d0d0d0]"}`}>
                    <SelectValue placeholder={loadingApprovers ? "Loading…" : "Select approver…"} />
                    {loadingApprovers && <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-500 ml-auto" />}
                  </SelectTrigger>
                  <SelectContent className="max-h-60">
                    {loadingApprovers ? (
                      <div className="flex items-center justify-center py-3 gap-2 text-xs text-muted-foreground">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-500" /> Loading…
                      </div>
                    ) : supervisors.length === 0 && approvers.length === 0 ? (
                      <div className="text-xs text-muted-foreground py-3 text-center">No approvers available</div>
                    ) : (
                      <>
                        {supervisors.length > 0 && (
                          <>
                            <div className="px-2 py-1 text-xs font-medium text-muted-foreground">Direct Supervisor</div>
                            {supervisors.map(s => (
                              <SelectItem key={s.id} value={String(s.id)} className="text-xs">
                                {s.label}
                              </SelectItem>
                            ))}
                          </>
                        )}
                        {approvers.length > 0 && (
                          <>
                            <div className="px-2 py-1 text-xs font-medium text-muted-foreground">Approvers</div>
                            {approvers.map(a => {
                              const role = a.role === "superadmin" ? "Super Admin" : a.role === "admin" ? "Admin" : a.role;
                              return (
                                <SelectItem key={a.id} value={String(a.id)} className="text-xs">
                                  {a.label} <span className="text-muted-foreground">({role})</span>
                                </SelectItem>
                              );
                            })}
                          </>
                        )}
                      </>
                    )}
                  </SelectContent>
                </Select>
                {errors.approverId && (
                  <p style={{ fontSize: 11, color: "#ef4444", display: "flex", alignItems: "center", gap: 3 }}>
                    <AlertCircle size={11} />{errors.approverId}
                  </p>
                )}
              </div>
            </div>

            {/* Pay mode — toggle shown only when the policy allows both; otherwise fixed */}
            {leaveType && selectedPolicy && (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {bothPayModesAllowed && (
                  <div style={{ display: "flex", gap: 6 }}>
                    <button
                      type="button"
                      onClick={() => setPayMode("paid")}
                      style={{
                        flex: 1, padding: "8px 10px", borderRadius: 8, fontSize: 12, fontWeight: 500, cursor: "pointer",
                        border: `0.5px solid ${payMode === "paid" ? "#3b6d11" : "#d0d0d0"}`,
                        background: payMode === "paid" ? "#eaf3de" : "#fff",
                        color: payMode === "paid" ? "#3b6d11" : "#888",
                      }}
                    >
                      Paid
                    </button>
                    <button
                      type="button"
                      onClick={() => setPayMode("unpaid")}
                      style={{
                        flex: 1, padding: "8px 10px", borderRadius: 8, fontSize: 12, fontWeight: 500, cursor: "pointer",
                        border: `0.5px solid ${payMode === "unpaid" ? "#633806" : "#d0d0d0"}`,
                        background: payMode === "unpaid" ? "#faeeda" : "#fff",
                        color: payMode === "unpaid" ? "#633806" : "#888",
                      }}
                    >
                      Unpaid
                    </button>
                  </div>
                )}
                {resolvedIsPaid ? (
                  <div style={{ background: "#eaf3de", border: "0.5px solid #97c459", borderRadius: 8, padding: "10px 12px", display: "flex", alignItems: "flex-start", gap: 8 }}>
                    <CheckCircle2 size={15} color="#3b6d11" style={{ flexShrink: 0, marginTop: 1 }} />
                    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                      <div style={{ fontSize: 12, fontWeight: 500, color: "#3b6d11" }}>Paid leave</div>
                      <div style={{ fontSize: 11, color: "#888" }}>You will be compensated for this leave period.</div>
                      <div style={{ fontSize: 11, fontWeight: 500, color: "#f97316", marginTop: 3, display: "flex", alignItems: "center", gap: 4 }}>
                        <Clock size={11} />
                        {Number(selectedPolicy.balanceHours) || 0}h available balance
                      </div>
                    </div>
                  </div>
                ) : (
                  <div style={{ background: "#faeeda", border: "0.5px solid #ef9f27", borderRadius: 8, padding: "10px 12px", display: "flex", alignItems: "flex-start", gap: 8 }}>
                    <AlertCircle size={15} color="#633806" style={{ flexShrink: 0, marginTop: 1 }} />
                    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                      <div style={{ fontSize: 12, fontWeight: 500, color: "#633806" }}>Unpaid leave</div>
                      <div style={{ fontSize: 11, color: "#888" }}>This leave will not be compensated by your employer.</div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Start date + time */}
            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <div style={FIELD_LABEL}>
                <Calendar size={12} /> Start date <span style={{ color: "#f97316" }}>*</span>
              </div>
              <div className={`grid gap-2 ${showTimeInputs ? "grid-cols-[1fr_110px]" : "grid-cols-1"}`}>
                <input
                  type="date"
                  value={startDate}
                  onChange={e => { setStartDate(e.target.value); setErrors(er => ({ ...er, startDate: undefined })); }}
                  style={{ ...INPUT_BASE, border: `0.5px solid ${errors.startDate ? "#ef4444" : "#d0d0d0"}` }}
                />
                {showTimeInputs && <input
                  type="time"
                  value={startTime}
                  onChange={e => setStartTime(e.target.value)}
                  disabled={timesDisabled}
                  style={{
                    ...INPUT_BASE, width: 110, border: "0.5px solid #d0d0d0",
                    background: timesDisabled ? "#f5f5f3" : undefined,
                    color:      timesDisabled ? "#bbb"    : undefined,
                    cursor:     timesDisabled ? "not-allowed" : undefined,
                  }}
                />}
              </div>
              {errors.startDate && (
                <p style={{ fontSize: 11, color: "#ef4444", display: "flex", alignItems: "center", gap: 3 }}>
                  <AlertCircle size={11} />{errors.startDate}
                </p>
              )}
              {/* BB-160: leave notice rule hint */}
              {noticeText && !errors.startDate && (
                <p className="text-[11px] text-muted-foreground">{noticeText}</p>
              )}
            </div>

            {/* End date + time + duration */}
            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <div style={FIELD_LABEL}>
                <Calendar size={12} /> End date <span style={{ color: "#f97316" }}>*</span>
              </div>
              <div className={`grid gap-2 ${showTimeInputs ? "grid-cols-[1fr_110px]" : "grid-cols-1"}`}>
                <input
                  type="date"
                  value={endDate}
                  onChange={e => { setEndDate(e.target.value); setErrors(er => ({ ...er, endDate: undefined })); }}
                  style={{ ...INPUT_BASE, border: `0.5px solid ${errors.endDate ? "#ef4444" : "#d0d0d0"}` }}
                />
                {showTimeInputs && <input
                  type="time"
                  value={endTime}
                  onChange={e => setEndTime(e.target.value)}
                  disabled={timesDisabled}
                  style={{
                    ...INPUT_BASE, width: 110, border: "0.5px solid #d0d0d0",
                    background: timesDisabled ? "#f5f5f3" : undefined,
                    color:      timesDisabled ? "#bbb"    : undefined,
                    cursor:     timesDisabled ? "not-allowed" : undefined,
                  }}
                />}
              </div>
              {errors.endDate && (
                <p style={{ fontSize: 11, color: "#ef4444", display: "flex", alignItems: "center", gap: 3 }}>
                  <AlertCircle size={11} />{errors.endDate}
                </p>
              )}
              {previewDays ? (
                <p className="text-[11px] text-muted-foreground">
                  {showTimeInputs
                    ? "The times apply only to days with no scheduled shift, capped at your company's default shift length."
                    : "No times needed: the leave follows your scheduled shifts, minus any time you already worked."}
                </p>
              ) : hasRealShiftDay ? (
                <p style={{ fontSize: 11, color: "#bbb" }}>
                  Time window not needed — every day in this range already has a scheduled shift.
                </p>
              ) : hasFallbackDay ? (
                <p style={{ fontSize: 11, color: "#bbb" }}>
                  Used to compute hours for days with no scheduled shift (including weekends/holidays), capped at your company&apos;s default shift length.
                </p>
              ) : null}
              {duration && (
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 2 }}>
                  <Clock size={12} color="#bbb" />
                  <span style={{ background: "#faeeda", color: "#633806", borderRadius: 20, fontSize: 11, fontWeight: 500, padding: "2px 8px" }}>
                    {duration} day{duration === 1 ? "" : "s"}
                  </span>
                  <span style={{ fontSize: 11, color: "#bbb" }}>duration</span>
                </div>
              )}
            </div>

            {/* Duplicate request warning */}
            {duplicateConflict && (
              <div style={{ background: "#fcebeb", border: "0.5px solid #f09595", borderRadius: 8, padding: "10px 12px", display: "flex", alignItems: "flex-start", gap: 8 }}>
                <AlertCircle size={15} color="#791f1f" style={{ flexShrink: 0, marginTop: 1 }} />
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <div style={{ fontSize: 12, fontWeight: 500, color: "#791f1f" }}>A request already exists for this period</div>
                  <div style={{ fontSize: 11, color: "#a33" }}>
                    You have a <strong>{duplicateConflict.status === "approved" ? "approved" : "pending"}</strong> {duplicateConflict.leaveType} request
                    from {toLocalDate(duplicateConflict.startDate).toLocaleDateString("en-US", { month: "short", day: "numeric" })} – {toLocalDate(duplicateConflict.endDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}.
                    Please choose a different date range.
                  </div>
                </div>
              </div>
            )}

            {/* Affected schedules — shown when both dates are valid */}
            {startDate && endDate && duration && (
              <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <div style={FIELD_LABEL}>
                    <CalendarDays size={12} /> Affected schedules
                  </div>
                  <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "#888", cursor: "pointer" }}>
                    <Checkbox
                      checked={includeWeekends}
                      onCheckedChange={v => setIncludeWeekends(!!v)}
                    />
                    Include weekends
                  </label>
                </div>
                <p style={{ fontSize: 11, color: "#bbb", marginTop: -3 }}>
                  When off, Saturdays/Sundays with no scheduled shift won&apos;t count toward this leave. A weekend day with a real scheduled shift is always included.
                </p>
                {previewDays ? (
                  // BB-168: what the leave covers, day by day (worked time taken out on punched days)
                  <div className={`border border-neutral-200 dark:border-neutral-700 rounded-lg overflow-hidden transition-opacity ${loadingSchedules ? "opacity-60" : ""}`}>
                    <div className="flex items-center justify-between px-3 py-2 bg-neutral-50 dark:bg-neutral-800/50 border-b border-neutral-200 dark:border-neutral-700 text-[11px] text-neutral-500">
                      <span className="flex items-center gap-1.5 font-medium">
                        <CalendarDays className="h-3.5 w-3.5" /> What this leave covers
                        {loadingSchedules && <Loader2 className="h-3 w-3 animate-spin" />}
                      </span>
                      <span>{previewDays.length} day{previewDays.length === 1 ? "" : "s"}</span>
                    </div>
                    {previewDays.length === 0 ? (
                      <div className="px-3 py-2.5 text-xs text-neutral-500">Nothing to charge in this range.</div>
                    ) : previewDays.map((d, i) => {
                      const iso = dayDateOf(d);
                      return (
                        <LeavePreviewDay
                          key={iso ?? i}
                          day={d}
                          last={i === previewDays.length - 1}
                          shifts={affectedSchedules.filter(sh => !sh.isFallback && sh.userShiftId && sh.assignedDate?.slice(0, 10) === iso)}
                          shiftSelection={shiftSelection}
                          onToggleShift={(id, v) => setShiftSelection(prev => ({ ...prev, [id]: v }))}
                          shiftTime={sh => (sh.startTimeLocal && sh.endTimeLocal
                            ? `${overlapTime(sh.startTimeLocal, sh.assignedDate.slice(0, 10))} – ${overlapTime(sh.endTimeLocal, sh.assignedDate.slice(0, 10))}`
                            : `${fmtShiftTime(sh.startTime)} – ${fmtShiftTime(sh.endTime)}`)}
                        />
                      );
                    })}
                    <div className="flex items-center justify-between gap-3 px-3 py-2 bg-neutral-50 dark:bg-neutral-800/50 border-t border-neutral-200 dark:border-neutral-700 text-[11px]">
                      <span className="text-neutral-500">Total leave</span>
                      <span className="flex items-center gap-1.5">
                        <span className="font-medium text-orange-600">{fmtHrs(previewHours)}</span>
                        {selectedPolicy && resolvedIsPaid && (
                          <span className={previewHours > (Number(selectedPolicy.balanceHours) || 0) ? "text-amber-700 dark:text-amber-400" : "text-neutral-400"}>
                            of {fmtHrs(selectedPolicy.balanceHours)} available
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                ) : loadingSchedules ? (
                  <div style={{ height: 44, background: "#f5f5f3", borderRadius: 8, animation: "pulse 1.5s ease-in-out infinite" }} className="animate-pulse" />
                ) : affectedSchedules.length === 0 ? (
                  <div style={{ border: "0.5px solid #e5e5e5", borderRadius: 8, overflow: "hidden" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 7, padding: "10px 12px", fontSize: 12, color: "#888" }}>
                      <CalendarX size={15} color="#bbb" />
                      No scheduled shifts for this period.
                    </div>
                  </div>
                ) : (
                  <div style={{ border: "0.5px solid #e5e5e5", borderRadius: 8, overflow: "hidden" }}>
                    {/* Schedule list header */}
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 12px", background: "#fafaf9", borderBottom: "0.5px solid #e5e5e5" }}>
                      <div style={{ fontSize: 11, fontWeight: 500, color: "#888", display: "flex", alignItems: "center", gap: 5 }}>
                        <CalendarDays size={13} /> Shifts that will be on leave
                      </div>
                      <div style={{ fontSize: 11, color: "#bbb" }}>
                        {affectedSchedules.length} day{affectedSchedules.length > 1 ? "s" : ""}
                      </div>
                    </div>
                    {/* Rows */}
                    {affectedSchedules.map((s, i) => {
                      // BB-054: only a date with 2+ real shifts gets a per-shift
                      // checkbox — a single shift or a fallback day is unambiguous.
                      const isMultiShiftDay = !s.isFallback && (realShiftCountByDate[s.assignedDate.slice(0, 10)] || 0) >= 2;
                      const isDeselectedShift = !!s.userShiftId && shiftSelection[s.userShiftId] === false;
                      const isExcluded = s.excludedByWeekend || isDeselectedShift;
                      return (
                        <div
                          key={s.userShiftId ?? i}
                          style={{
                            display: "flex", alignItems: "center", justifyContent: "space-between",
                            padding: "8px 12px", borderBottom: i < affectedSchedules.length - 1 ? "0.5px solid #e5e5e5" : "none",
                            gap: 10, opacity: isExcluded ? 0.5 : 1,
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            {isMultiShiftDay && (
                              <Checkbox
                                checked={shiftSelection[s.userShiftId] !== false}
                                onCheckedChange={v => setShiftSelection(prev => ({ ...prev, [s.userShiftId]: !!v }))}
                              />
                            )}
                            <div>
                              <div style={{ fontSize: 12, fontWeight: 500 }}>{fmtDate(s.assignedDate.slice(0, 10))}</div>
                              {s.isFallback ? (
                                <div style={{ fontSize: 11, color: "#bbb", marginTop: 1 }}>
                                  No shift scheduled{s.excludedByWeekend ? " — excluded (weekend)" : ""}
                                </div>
                              ) : (
                                <>
                                  <div style={{ fontSize: 11, color: "#888", marginTop: 1 }}>{s.shiftName}</div>
                                  <div style={{ fontSize: 11, color: "#bbb", marginTop: 1, display: "flex", alignItems: "center", gap: 4 }}>
                                    <Clock size={11} />
                                    {/* BB-124: shift's own zone from the server (display-ready);
                                        falls back to browser-local until the server sends it */}
                                    {s.startTimeLocal && s.endTimeLocal
                                      ? <>{overlapTime(s.startTimeLocal, s.assignedDate.slice(0, 10))} → {overlapTime(s.endTimeLocal, s.assignedDate.slice(0, 10))}{s.zoneLabel ? ` (${s.zoneLabel} time)` : ""}</>
                                      : <>{fmtShiftTime(s.startTime)} → {fmtShiftTime(s.endTime)}</>}
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                          <div style={{ fontSize: 12, fontWeight: 500, color: "#f97316", whiteSpace: "nowrap", textDecoration: isExcluded ? "line-through" : "none" }}>
                            {Number(s.scheduledHours).toFixed(2)}h
                          </div>
                        </div>
                      );
                    })}
                    {/* Footer totals */}
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "7px 12px", background: "#fafaf9", borderTop: "0.5px solid #e5e5e5" }}>
                      <span style={{ fontSize: 11, color: "#888" }}>Total hours affected</span>
                      <span style={{ fontSize: 11, fontWeight: 500, color: "#f97316" }}>{totalAffectedHours.toFixed(2)}h</span>
                    </div>
                  </div>
                )}

                {/* BB-168: days that can't be taken block Submit; say which ones */}
                {(refusedDates.length > 0 || submitRefusal?.code === "LEAVE_NO_HOURS") && (
                  <div className="flex items-start gap-1.5 mt-1 text-xs text-red-600 dark:text-red-400">
                    <AlertCircle className="h-3.5 w-3.5 flex-shrink-0 mt-px" />
                    <div>
                      {clockedInDates.length > 0 && (
                        <p>Clock out first to file leave for {clockedInDates.map(shortDay).join(", ")}.</p>
                      )}
                      {workedDates.length > 0 && (
                        <p>Nothing to take on {workedDates.map(shortDay).join(", ")}. Change the dates to leave {workedDates.length === 1 ? "that day" : "those days"} out.</p>
                      )}
                      {refusedDates.length === 0 && <p>{submitRefusal.message}</p>}
                    </div>
                  </div>
                )}

                {/* BB-124: leave overlaps a punch — submit refusal wins over the preview */}
                {!loadingSchedules && (submitConflicts.length > 0 || punchOverlaps.length > 0) && (
                  <div className="flex flex-col gap-1 mt-1 text-xs text-amber-700 dark:text-amber-400">
                    <div className="flex items-center gap-1.5 font-medium">
                      <AlertCircle className="h-3.5 w-3.5 flex-shrink-0" />
                      {submitConflicts.length > 0
                        ? "This leave can't be submitted — it overlaps time you already punched:"
                        : "This leave overlaps time you already punched:"}
                    </div>
                    <ul className="pl-5 list-disc">
                      {(submitConflicts.length > 0 ? submitConflicts : punchOverlaps).map((o, i) => (
                        <li key={o.timeLogId ?? i}>{fmtPunchOverlap(o)}</li>
                      ))}
                    </ul>
                    <p className="text-muted-foreground">
                      Clock out first, choose times outside the punch, or untick that shift. Your supervisor can also correct the punch.
                      {submitConflicts.length === 0 && " Unticking a shift may clear this — the final check happens when you submit."}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Reason */}
            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <div style={FIELD_LABEL}>
                <FileText size={12} /> Reason <span style={{ color: "#f97316" }}>*</span>
                <span style={{ fontSize: 11, color: reason.trim().length >= 10 ? "#3b6d11" : "#bbb", fontWeight: 400, marginLeft: "auto" }}>
                  {reason.trim().length}/10 min
                </span>
              </div>
              <Textarea
                value={reason}
                onChange={e => { setReason(e.target.value); setErrors(er => ({ ...er, reason: undefined })); }}
                placeholder="Provide a reason for your leave request (at least 10 characters)…"
                className={`resize-none text-xs border-[0.5px] rounded-lg min-h-[72px] ${errors.reason ? "border-red-500" : "border-[#d0d0d0]"}`}
              />
              {errors.reason && (
                <p style={{ fontSize: 11, color: "#ef4444", display: "flex", alignItems: "center", gap: 3 }}>
                  <AlertCircle size={11} />{errors.reason}
                </p>
              )}
            </div>
          </div>

          {/* Footer */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "12px 16px", borderTop: "0.5px solid #e5e5e5", flexShrink: 0, flexWrap: "wrap" }}>
            <div style={{ fontSize: 11, color: "#bbb", display: "flex", alignItems: "center", gap: 4, flex: 1, minWidth: 160 }}>
              <ShieldCheck size={13} />
              Nothing changes until your approver confirms.
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Button
                variant="outline"
                className="h-8 text-xs rounded-lg border-[0.5px] border-[#d0d0d0] px-3"
                onClick={() => { setModalOpen(false); resetForm(); }}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button
                onClick={handleSubmit}
                disabled={submitting || !leaveType || !approverId || !startDate || !endDate || reason.trim().length < 10 || !!duplicateConflict || refusedDates.length > 0}
                className="h-8 text-xs rounded-lg bg-orange-500 hover:bg-orange-600 text-white px-3 gap-1.5"
              >
                {submitting
                  ? <><Loader2 className="h-3.5 w-3.5 animate-spin" />Submitting…</>
                  : <><Send className="h-3.5 w-3.5" />Submit request</>}
              </Button>
            </div>
          </div>

        </DialogContent>
      </Dialog>

      {/* Cancel request confirmation — reason is optional (no balance effect while pending) */}
      <Dialog open={cancelConfirmOpen} onOpenChange={open => { if (!cancelling) { setCancelConfirmOpen(open); if (!open) setCancelNote(""); } }}>
        <DialogContent className="sm:max-w-[440px] p-0 gap-0 overflow-hidden" style={{ borderRadius: 12, border: "0.5px solid #e5e5e5" }}>
          <VisuallyHidden><DialogTitle>Cancel leave request</DialogTitle></VisuallyHidden>
          <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
            <div>
              <div style={{ fontSize: 14, fontWeight: 600, color: "#222" }}>Cancel this leave request?</div>
              <div style={{ fontSize: 12, color: "#888", marginTop: 2 }}>This withdraws your pending request. It hasn't been approved yet, so no leave balance is affected.</div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <div style={FIELD_LABEL}>
                <FileText size={12} /> Reason (optional)
              </div>
              <Textarea
                value={cancelNote}
                onChange={e => setCancelNote(e.target.value)}
                placeholder="Why are you cancelling this request? (optional)"
                className="resize-none text-xs border-[0.5px] rounded-lg min-h-[64px] border-[#d0d0d0]"
              />
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Button
                variant="outline"
                onClick={() => { setCancelConfirmOpen(false); setCancelNote(""); }}
                disabled={cancelling}
                className="h-8 text-xs rounded-lg px-3"
              >
                Keep request
              </Button>
              <Button
                onClick={handleCancel}
                disabled={cancelling}
                className="h-8 text-xs rounded-lg bg-red-600 hover:bg-red-700 text-white px-3 gap-1.5"
              >
                {cancelling
                  ? <><Loader2 className="h-3.5 w-3.5 animate-spin" />Cancelling…</>
                  : <><X className="h-3.5 w-3.5" />Cancel request</>}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
