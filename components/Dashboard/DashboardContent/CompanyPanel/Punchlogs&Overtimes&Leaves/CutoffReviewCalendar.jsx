// components/Dashboard/DashboardContent/CompanyPanel/Punchlogs&Overtimes&Leaves/CutoffReviewCalendar.jsx
// BB-121 (phase 1): Calendar Type cutoff review page — employee list, Overtime card,
// "Period at a glance" calendar and a day panel. Same endpoints/actions as the List Type
// (shared via ./cutoffReviewShared). Hand-off rules followed here:
//   - /approvals is loaded once; again only after an action or a Sync (never prefetched);
//   - OT is never recalculated in the browser — only the server's OT blocks are shown;
//   - neighbouring-cutoff days are greyed with no hours, no "carried in" totals;
//   - days are bucketed in the company time zone from the response.
// Phase 2 (not here yet): B&C shift-picker specifics, fixed-hours summary/edit, Training-day dialog.
//
// Redesign 2026-11-27 (docs/BizBuddy-cutoff-review.html): employee list on the right, Sun–Sat calendar
// with a Week column, in-page List | Calendar, day opens Inline (under its week) or in a Side panel,
// one-decision day panel for a single staff punch ("Approve with OT" / "No OT" / Exclude), clean-day
// bulk approve, auto-advance + Undo, keyboard shortcuts. Other day types keep the detailed rows.
"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Search,
  RefreshCw,
  Check,
  X,
  AlertCircle,
  Loader2,
  RotateCcw,
  Pencil,
  GraduationCap,
  GitMerge,
  CheckCircle2,
  TrendingUp,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  List as ListIcon,
  CalendarDays,
  Camera,
  Keyboard,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Popover, PopoverContent, PopoverTrigger, PopoverAnchor } from "@/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { toast, Toaster } from "sonner";
import { CALENDAR_PREVIEW_ONLY as PREVIEW, PREVIEW_TIP, listViewHref } from "@/lib/cutoffCalendarPreview";
import {
  enumeratePeriodDays,
  fmtShiftTime,
  fromCompanyTzInput,
  SEGMENT_LABELS,
  useCutoffReview,
  CutoffReviewDialogs,
  OtPreApprovalContext, // BB-161
  OtRequestLine,        // BB-161
  OtRuleNote,           // BB-161
} from "./cutoffReviewShared";
import { CutoffHistoryButton } from "./cutoffPeriodsShared"; // BB-149 follow-up
import { FacePhotoProvider, FacePhotoIcons, FacePhotoViewer } from "./cutoffFacePhotos"; // BB-141
import CutoffSwitcher from "./CutoffSwitcher";
import CutoffSyncButton from "./CutoffSyncButton";
import useAccountRole from "@/lib/hooks/useAccountRole";

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** 8.8166 → "8.82h" */
const fmtH = (n) => `${parseFloat((Number(n) || 0).toFixed(2))}h`;

/** ISO → "6:45 AM" in the company zone */
const fmtTime = (iso, tz) =>
  iso ? new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: tz }) : "—";

/** "Asia/Manila" → "Manila", "America/Los_Angeles" → "Los Angeles" (for the shift-zone hint) */
const zoneCity = (z) => String(z || "").split("/").pop().replace(/_/g, " ");

/** "YYYY-MM-DD" → "Tue, Nov 10" */
const fmtIsoDay = (iso) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
};

/** "YYYY-MM-DD" → "Nov 13" */
const fmtShortDate = (iso) => {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
};

/** "Oct 28 – Nov 10, 2026" */
const fmtRange = (start, end) => {
  if (!start || !end) return "—";
  const [sy, sm, sd] = start.slice(0, 10).split("-").map(Number);
  const [ey, em, ed] = end.slice(0, 10).split("-").map(Number);
  const s = new Date(Date.UTC(sy, sm - 1, sd, 12));
  const e = new Date(Date.UTC(ey, em - 1, ed, 12));
  const sLabel = s.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC", ...(sy !== ey ? { year: "numeric" } : {}) });
  const eLabel = e.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  return `${sLabel} – ${eLabel}`;
};

const isoAddDays = (iso, n) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n, 12)).toISOString().slice(0, 10);
};
/** 0 = Mon … 6 = Sun */
const isoWeekday = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return (new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay() + 6) % 7;
};

/**
 * Unpaid lunch inside a window — same as the server's lunchOverlapMs (timeLogComputeUtils.js, BB-092):
 * the part of a completed lunch that overlaps [start, end]; auto lunches marked non-deductible don't count.
 */
const lunchOverlapMs = (lb, start, end) => {
  if (!lb?.start || !lb?.end || !start || !end) return 0;
  if (lb.auto && lb.deductible === false) return 0;
  const s = Math.max(new Date(lb.start).getTime(), new Date(start).getTime());
  const e = Math.min(new Date(lb.end).getTime(),   new Date(end).getTime());
  return Math.max(0, e - s);
};

/** Minutes of unpaid lunch on a day (deductible lunches inside each punch) — for the "Lunch Nm" chip */
const dayLunchMinutes = (items) => {
  let ms = 0;
  items.forEach((it) => {
    if (it.type === "driver_group") {
      const { rawIn, rawOut } = driverRaw(it);
      ms += lunchOverlapMs(it.segments[0]?.lunchBreak, rawIn, rawOut || it.segments[it.segments.length - 1]?.segmentEndIso);
    } else if (!["leave", "absent", "unsynced", "rest"].includes(it.type)) {
      leafsOf(it).forEach((p) => { ms += lunchOverlapMs(p.lunchBreak, p.rawTimeIn, p.rawTimeOut); });
    }
  });
  return Math.round(ms / 60000);
};

/**
 * Whole minutes from a to b, with each time read to the minute first (seconds dropped), exactly as
 * shown on screen: 7:45:30 → 8:00 = 15 (not 14), 7:00:40 vs 6:45 = 15 (not 16).
 */
const toMinute = (t) => Math.floor(new Date(t).getTime() / 60000);
const minutesBetween = (a, b) => toMinute(b) - toMinute(a);

const itemDate = (r) => r.date || r.segments?.[0]?.date || r.punches?.[0]?.date;
const leafsOf  = (r) => (r.type === "driver_group" ? r.segments : r.type === "punch_group" ? r.punches : [r]);
const NON_ACTIONABLE = new Set(["absent", "leave", "unsynced", "rest"]);

const stripHtml = (s) => (s || "").replace(/<[^>]+>/g, "").replace(/&rarr;/g, "→").replace(/&nbsp;/g, " ");

/** Raw clock in/out of a driver day (original times when the punch was edited) */
const driverRaw = (group) => {
  const s0 = group.segments[0] || {};
  const useOriginal = s0.originalTimeIn && s0.originalTimeOut;
  return {
    rawIn:  useOriginal ? s0.originalTimeIn  : s0.rawTimeIn,
    rawOut: useOriginal ? s0.originalTimeOut : s0.rawTimeOut,
  };
};

/** Minutes the driver_pm segment ran past its window on this driver day (0 if not) */
const pmPastMinutes = (group) => {
  const pm = group.segments.find((s) => s.segmentType === "driver_pm");
  const { rawOut } = driverRaw(group);
  if (!pm?.segmentEndIso || !rawOut) return 0;
  return Math.max(0, minutesBetween(pm.segmentEndIso, rawOut));
};

/** Everything the calendar needs for one employee on one day */
function dayInfo(emp, label) {
  const items  = emp.records.filter((r) => itemDate(r) === label);
  const leafs  = items.flatMap(leafsOf).filter((l) => !NON_ACTIONABLE.has(l.type));
  const leaves = items.filter((r) => r.type === "leave");
  const unsynced = items.filter((r) => r.type === "unsynced");

  const punchHours = leafs.reduce((s, l) => (l.localStatus === "excluded" || l.isFixedHours ? s : s + (l.hours || 0)), 0);
  const leaveHours = leaves.reduce((s, l) => s + (l.payableHours ?? l.hours ?? 0), 0);
  const pastMin = items.filter((r) => r.type === "driver_group").reduce((s, g) => s + pmPastMinutes(g), 0);

  let status = "off";
  if (leafs.some((l) => l.type === "conflict" && !l.localStatus)) status = "conflict";
  else if (leafs.some((l) => !l.localStatus && !l.isFixedHours)) status = "pending";
  else if (leafs.length && leafs.every((l) => l.localStatus === "excluded" || l.isFixedHours)) status = "excluded";
  else if (leafs.length) status = "approved";
  else if (leaves.length) status = "leave";
  else if (unsynced.length) status = "unsynced";

  return {
    items, leafs, leaves, unsynced, status, pastMin,
    hours: punchHours + leaveHours,
    training: leafs.some((l) => l.punchType === "TRAINING"),
  };
}

const DAY_STYLE = {
  approved: "border-green-200 bg-green-50 dark:border-green-900 dark:bg-green-950/20",
  pending:  "border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900",
  conflict: "border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/20",
  excluded: "border-neutral-200 bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-800/60",
  leave:    "border-blue-200 bg-blue-50 dark:border-blue-900 dark:bg-blue-950/20",
  unsynced: "border-dashed border-amber-300 bg-amber-50/50 dark:border-amber-800 dark:bg-amber-950/10",
  off:      "border-neutral-200 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900/40",
};

/** Regular punch: server flags only (beyond grace / "Clock-in will snap") → { tone, mins } */
const punchClockIn = (p) => {
  if (!p.scheduleInfo || p.type === "unscheduled") return null;
  if (p.lateStatus === "beyond_grace") return { tone: "beyond", mins: Math.round(p.lateMinutes) };
  if (p.tags?.some((t) => t.label === "Clock-in will snap" || t.label?.startsWith("Within grace"))) return { tone: "grace", mins: null };
  return { tone: "ok", mins: 0 };
};

/** Excluded records: greyed and struck through (not paid) */
const EXCLUDED_TEXT = "text-neutral-400 dark:text-neutral-600 line-through";

const DAY_NOTE = {
  pending:  "Pending",
  conflict: "Punch vs leave",
  excluded: "Excluded",
  leave:    "Leave",
  unsynced: "Not synced",
  off:      "No punches",
};

// ─────────────────────────────────────────────────────────────────────────────
// SUB-COMPONENTS
// ─────────────────────────────────────────────────────────────────────────────
const Avatar = ({ emp, size = "w-9 h-9 text-sm" }) => (
  // background is the per-employee colour assigned at runtime by the shared hook
  <div className={`${size} rounded-full flex items-center justify-center font-bold text-white flex-shrink-0`} style={{ background: emp.color }}>
    {emp.initials}
  </div>
);

const Stat = ({ label, value, tone = "" }) => (
  <div className="text-right">
    <p className="text-[11px] font-bold uppercase tracking-wide text-neutral-500">{label}</p>
    <p className={`text-xl font-extrabold leading-tight ${tone || "text-neutral-900 dark:text-neutral-100"}`}>{value}</p>
  </div>
);

/** Small text link (no icons, per Carlo) */
const TextLink = ({ onClick, danger, disabled, title, children }) => (
  <button
    type="button"
    onClick={disabled ? undefined : onClick}
    disabled={disabled}
    title={title}
    className={`text-xs font-medium hover:underline underline-offset-2 disabled:opacity-40 disabled:cursor-not-allowed disabled:no-underline ${
      danger ? "text-red-600 dark:text-red-400" : "text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
    }`}
  >
    {children}
  </button>
);

// ─────────────────────────────────────────────────────────────────────────────
// FLAGS, CHIPS AND PAY DEFAULTS (concept v2)
// ─────────────────────────────────────────────────────────────────────────────

/** Today's date (YYYY-MM-DD) in the company time zone */
const todayIsoIn = (tz) => {
  try { return new Date().toLocaleDateString("en-CA", { timeZone: tz }); }
  catch { return new Date().toISOString().slice(0, 10); }
};

const CHIP = {
  ok:       "bg-green-50 text-green-700 border-green-200 dark:bg-green-950/30 dark:text-green-400 dark:border-green-900",
  grace:    "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800",
  late:     "bg-red-100 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900",
  missing:  "bg-white text-red-700 border-red-400 dark:bg-neutral-900 dark:text-red-400 dark:border-red-700",
  past:     "bg-orange-100 text-orange-800 border-orange-200 dark:bg-orange-900/30 dark:text-orange-300 dark:border-orange-800",
  early:    "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/30 dark:text-blue-300 dark:border-blue-900",
  neutral:  "bg-neutral-100 text-neutral-600 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700",
  review:   "bg-white text-orange-700 border-orange-300 dark:bg-neutral-900 dark:text-orange-300 dark:border-orange-800",
  outline:  "bg-white text-neutral-700 border-neutral-400 dark:bg-neutral-900 dark:text-neutral-300 dark:border-neutral-600",
  today:    "bg-white text-neutral-900 border-neutral-900 dark:bg-neutral-900 dark:text-neutral-100 dark:border-neutral-300",
};

/** `small`: calendar-cell size — smaller text, and wraps inside the cell instead of overflowing */
const Chip = ({ kind, small, children }) => (
  <span className={`inline-flex items-center font-semibold rounded-md border ${
    small ? "text-[10px] leading-tight px-1 py-px whitespace-normal break-words max-w-full" : "text-[11px] px-1.5 py-0.5 whitespace-nowrap"
  } ${CHIP[kind] || CHIP.neutral}`}>
    {children}
  </span>
);

/** Banner tint per chip kind */
const BANNER = {
  grace:   "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-200",
  late:    "border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/20 dark:text-red-200",
  missing: "border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/20 dark:text-red-200",
  past:    "border-orange-200 bg-orange-50 text-orange-900 dark:border-orange-900 dark:bg-orange-950/20 dark:text-orange-200",
  early:   "border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-900 dark:bg-blue-950/20 dark:text-blue-200",
  neutral: "border-neutral-200 bg-neutral-50 text-neutral-800 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200",
};

/**
 * Driver day: what happened at clock-in (vs the first window's start) and at clock-out
 * (vs the last window's end). Uses the times in /approvals only.
 *   entryIdx: the segment the clock-in lands in; earlier segments were missed (noAm when AM is one)
 *   inState:  late (beyond grace) | grace | early | ontime — against the ENTRY segment's start
 *   outState: noOut | past | leftEarly | exact
 * Server note: lateness within grace is stored as 0, so "grace" = after the window start but
 * not flagged beyond grace by the server.
 */
function analyzeDriverDay(group, windowMin, graceMin) {
  const segs  = group.segments;
  const first = segs[0];
  const last  = segs[segs.length - 1];
  const { rawIn, rawOut } = driverRaw(group);

  // The segment the clock-in actually lands in (first one whose window hasn't ended yet).
  // e.g. 9:53 AM → Regular (8:00–1:30): AM was missed, and Regular is 113 min late.
  let entryIdx = 0;
  if (rawIn) {
    const idx = segs.findIndex((x) => x.segmentEndIso && new Date(rawIn) < new Date(x.segmentEndIso));
    entryIdx = idx === -1 ? segs.length - 1 : idx;
  }
  const entry = segs[entryIdx];
  const noAm  = entryIdx > 0 && first?.segmentType === "driver_am";

  let inState = null;
  if (entry?.segmentStartIso && rawIn) {
    const late = minutesBetween(entry.segmentStartIso, rawIn);
    // Beyond grace = more than the company grace period, same limit as the server: grace + 59 s
    // (15-min grace → up to 7:00:59 is within grace for 6:45). The server's own flag isn't always
    // there for Driver/Aide punches, so it's only a fallback.
    const lateMs = new Date(rawIn) - new Date(entry.segmentStartIso);
    const beyond = lateMs > ((graceMin ?? 15) * 60 + 59) * 1000 || (entryIdx === 0 && first.lateStatus === "beyond_grace");
    if (late > 0) inState = { kind: beyond ? "late" : "grace", mins: late };
    else if (late < 0) inState = { kind: "early", mins: -late };
    else inState = { kind: "ontime", mins: 0 };
  }

  let outState = null;
  if (!rawOut) outState = { kind: "noOut" };
  else if (last?.segmentEndIso) {
    const d = minutesBetween(last.segmentEndIso, rawOut);
    outState = d > 0 ? { kind: "past", mins: d } : d < 0 ? { kind: "leftEarly", mins: -d } : { kind: "exact" };
    if (outState.kind === "past" && last.segmentType === "driver_pm") outState.seg = "PM";
  }

  // "Early Regular?": beyond grace AND within the company's early clock-in grace
  // (earlyClockInGraceMinutes — the server's "how early before a shift" rule; empty = always snap,
  // so 30 min is used then) before Regular starts — most likely an early Regular clock-in, not an AM run.
  let earlyRegular = null;
  const reg = segs.find((x) => x.segmentType === "regular");
  if (entryIdx === 0 && inState?.kind === "late" && first?.segmentType === "driver_am" && reg?.segmentStartIso && rawIn) {
    const before = minutesBetween(rawIn, reg.segmentStartIso);
    if (before >= 0 && before <= (windowMin ?? 30)) earlyRegular = { minsBefore: before, regularStart: reg.segmentStartIso };
  }
  return { rawIn, rawOut, inState, outState, first, last, earlyRegular, entryIdx, entry, noAm };
}

/** Hours between the raw clock-in and clock-out for a day's records (what's "on the clock") */
const clockedHours = (items) => items.reduce((sum, it) => {
  const span = (a, b) => (a && b ? Math.max(0, (new Date(b) - new Date(a)) / 3600000) : 0);
  if (it.type === "driver_group") {
    const { rawIn, rawOut } = driverRaw(it);
    const lunch = rawIn && rawOut ? lunchOverlapMs(it.segments[0]?.lunchBreak, rawIn, rawOut) / 3600000 : 0;
    return sum + Math.max(0, span(rawIn, rawOut) - lunch);
  }
  if (["leave", "absent", "unsynced", "rest"].includes(it.type)) return sum;
  return sum + leafsOf(it).reduce((x, p) => x + span(p.originalTimeIn || p.rawTimeIn, p.originalTimeOut || p.rawTimeOut), 0);
}, 0);

const inChip = (s) => {
  if (!s) return null;
  if (s.kind === "late")  return { kind: "late",    label: `Late ${s.mins}m` };
  if (s.kind === "grace") return { kind: "grace",   label: `Late ${s.mins}m · grace` };
  if (s.kind === "early") return { kind: "ok",      label: `✓ On time · ${s.mins}m early` };
  return { kind: "ok", label: "✓ On time" };
};
const outChip = (s) => {
  if (!s) return null;
  if (s.kind === "noOut")     return { kind: "missing", label: "No clock-out" };
  if (s.kind === "past")      return { kind: "past",    label: `+${s.mins}m ${s.seg || "past window"}` };
  if (s.kind === "leftEarly") return { kind: "early",   label: `Left ${s.mins}m early` };
  return null;
};

/** Regular punch: clock-in state from the server flags (see punchClockIn) */
const punchInState = (p) => {
  const ci = punchClockIn(p);
  if (!ci) return null;
  if (ci.tone === "beyond") return { kind: "late", mins: ci.mins };
  if (ci.tone === "grace")  return { kind: "grace", mins: ci.mins };
  return { kind: "ontime", mins: 0 };
};

/**
 * One decision row. Defaults follow Carlo's policy (concept v2):
 *   late (within or beyond grace) → Actual · early clock-in → Schedule
 *   PM past window → Actual · left early → Actual · No AM run → Actual (0h) · no clock-out → Hold
 * Hours: Schedule = window/shift length; Actual = the SERVER's hours for the record (grace-aware),
 * so the "Paying" total matches what approval pays.
 */
/**
 * What "Actual" (Raw) approval pays for a driver segment — mirrors the server's
 * approveDriverSegment (daycareCutoffStrategy.js):
 *   in  = later of clock-in and window start; within grace → window start
 *   out = actual clock-out on the last segment, otherwise the window end
 * The pending figure in /approvals is the raw time without the grace credit, so it isn't used here.
 * (Lunch inside the window is unpaid in both modes on the server; not applied in this preview.)
 */
const rawPayHours = (seg, isLast, a, graceMin) => {
  if (!seg.segmentStartIso || !seg.segmentEndIso) return Number(seg.hours) || 0;
  const start = new Date(seg.segmentStartIso).getTime();
  const end   = new Date(seg.segmentEndIso).getTime();
  const rawIn = a.rawIn ? new Date(a.rawIn).getTime() : start;
  const graceMs = ((graceMin ?? 15) * 60 + 59) * 1000; // same window as the server
  const lateMs  = rawIn - start;
  const inMs  = lateMs > 0 && lateMs <= graceMs ? start : Math.max(rawIn, start);
  const outMs = isLast && a.rawOut ? new Date(a.rawOut).getTime() : end;
  const lunch = lunchOverlapMs(seg.lunchBreak, inMs, outMs); // unpaid in Raw mode too (server BB-092)
  return Math.max(0, (outMs - inMs - lunch) / 3600000);
};

function segmentRow(seg, i, n, a, tz, graceMin) {
  const isFirst  = i === 0;
  const isLast   = i === n - 1;
  const isEntry  = i === a.entryIdx;            // the segment the clock-in lands in
  const isMissed = i < a.entryIdx;              // window ended before the clock-in
  const canS = seg.actions?.includes("approve-schedule");
  const canA = seg.actions?.includes("approve-raw");
  const lunchMs = lunchOverlapMs(seg.lunchBreak, seg.segmentStartIso, seg.segmentEndIso);
  const schedH = seg.segmentStartIso && seg.segmentEndIso
    ? Math.max(0, (new Date(seg.segmentEndIso) - new Date(seg.segmentStartIso) - lunchMs) / 3600000) // lunch unpaid in Schedule too
    : null;
  const actH   = rawPayHours(seg, isLast, a, graceMin);
  const lunchMin = Math.round(lunchMs / 60000);

  let options = [], pick = null, helper = {}, chips = [], matches = false;
  if (isLast && a.outState?.kind === "noOut") {
    options = ["hold", "schedule"]; pick = "hold";
    helper  = { hold: "Unpaid until the punch is fixed", schedule: "Pays the window" };
    chips.push(outChip(a.outState));
  } else if (isMissed) {
    options = ["actual", "schedule"]; pick = "actual";
    helper  = { actual: "Nothing on the clock in this window", schedule: "Pays the full window anyway" };
    chips.push(seg.segmentType === "driver_am" ? { kind: "missing", label: "No AM run" } : { kind: "missing", label: `No ${SEGMENT_LABELS[seg.segmentType] || "segment"} punch` });
  } else if (isEntry && a.inState && a.inState.kind !== "ontime") {
    const k = a.inState.kind;
    const m = a.inState.mins;
    pick   = k === "early" ? "schedule" : "actual"; // Carlo: any late clock-in defaults to Actual
    helper = {
      actual:   k === "grace" ? `Grace covers the ${m} late minute${m === 1 ? "" : "s"} · same hours either way`
              : k === "early" ? "Paid from the window start · early minutes aren't paid"
              : "Pays what was worked",
      schedule: k === "grace" ? `Grace covers the ${m} late minute${m === 1 ? "" : "s"}` : k === "early" ? "Early minutes aren't paid" : "Pays the full window",
    };
    if (a.earlyRegular) helper.actual = `Pays the ${minutesBetween(a.rawIn, seg.segmentEndIso)} min on the clock`;
    options = pick === "schedule" ? ["schedule", "actual"] : ["actual", "schedule"];
    chips.push(inChip(a.inState));
    if (a.earlyRegular) chips.push({ kind: "outline", label: "Early Regular?" });
  } else if (isLast && a.outState && a.outState.kind !== "exact") {
    const k = a.outState.kind;
    pick   = "actual"; // Carlo: past the window → Actual (the extra time may count toward OT); left early → Actual
    helper = {
      schedule: k === "past" ? `Caps at the ${fmtTime(seg.segmentEndIso, tz)} window` : "Pays the full window",
      actual:   k === "past" ? "Pays what was worked · may count toward OT" : "Pays what was worked",
    };
    options = pick === "schedule" ? ["schedule", "actual"] : ["actual", "schedule"];
    chips.push(outChip(a.outState));
  } else {
    matches = true;
  }
  options = options.filter((o) => o === "hold" || (o === "schedule" ? canS : canA));
  if (!matches && !options.includes(pick)) pick = options[0] ?? null;
  if (!matches && options.length === 0) matches = true;

  return {
    rec: seg,
    key: seg.id,
    kind: "segment",
    label: SEGMENT_LABELS[seg.segmentType] || seg.segmentType,
    windowText: `${fmtTime(seg.segmentStartIso, tz)} – ${fmtTime(seg.segmentEndIso, tz)}`,
    actIn:  isMissed ? null : isEntry ? a.rawIn : seg.segmentStartIso,
    actOut: isMissed ? null : isLast ? a.rawOut : seg.segmentEndIso,
    missed: isMissed,
    inState:  isEntry ? a.inState  : null,
    outState: isLast  ? a.outState : null,
    chips: chips.filter(Boolean),
    options, pick, helper, matches,
    matchText: "punches match the window",
    lunchMin,
    hours: { schedule: schedH, actual: actH, hold: 0 },
    scheduleLabel: "Schedule",
    bulkSchedule: true,
    earlyRegular: isEntry ? a.earlyRegular : null,
  };
}

/** Shift time ("HH:mm", or a 1970 ISO holding the wall time in UTC — how fmtShiftTime reads it) → "HH:mm" */
const shiftHHMM = (t) => {
  if (!t) return null;
  if (/^\d{1,2}:\d{2}$/.test(t)) return t.padStart(5, "0");
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return null;
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
};

/**
 * Staff (Regular-only) punch vs its shift, e.g. 8:00 AM – 1:30 PM, in the company time zone.
 * Hours mirror the server's REGULAR approval (daycareCutoffStrategy.js), lunch deducted:
 *   Schedule — in: shift start if early or within grace, else the real clock-in;
 *              out: capped at the shift end (the real time if earlier); no clock-out → shift end
 *   Actual   — in: shift start only within grace (early minutes are paid); out: the real clock-out
 */
function staffAnalysis(p, tz, graceMin, shiftMap, earlyOutMin = 20) {
  const rawIn  = p.originalTimeIn  || p.rawTimeIn;   // original = the real punch once approved
  const rawOut = p.originalTimeOut || p.rawTimeOut;
  // /approvals has no shift times for regular punches → fall back to the punch's shift from /api/timelogs
  const sh   = shiftMap?.[p.timeLogId];
  const sIn  = shiftHHMM(p.scheduleInfo?.shiftStart || sh?.start);
  const sOut = shiftHHMM(p.scheduleInfo?.shiftEnd   || sh?.end);
  if (!rawIn || !sIn || !sOut) return null;

  // Server (after v2.11.26): read the shift in its own zone, falling back to the company zone.
  // The punch's day and the shift times are both taken in that zone. Display stays in the company zone.
  const zone     = sh?.tz || tz;
  const dateStr  = new Date(rawIn).toLocaleDateString("en-CA", { timeZone: zone });
  const startIso = fromCompanyTzInput(`${dateStr}T${sIn}`, zone);
  let endIso     = fromCompanyTzInput(`${dateStr}T${sOut}`, zone);
  if (sh?.crossesMidnight || new Date(endIso) <= new Date(startIso)) {
    endIso = fromCompanyTzInput(`${isoAddDays(dateStr, 1)}T${sOut}`, zone); // end is the next day
  }

  const graceMs = ((graceMin ?? 15) * 60 + 59) * 1000;            // same limit as the server
  const lateMs  = new Date(rawIn) - new Date(startIso);
  const late    = minutesBetween(startIso, rawIn);
  const inState = late > 0 ? { kind: lateMs > graceMs ? "late" : "grace", mins: late }
                : late < 0 ? { kind: "early", mins: -late }
                : { kind: "ontime", mins: 0 };

  let outState;
  if (!rawOut) outState = { kind: "noOut" };
  else {
    const d = minutesBetween(endIso, rawOut);
    outState = d > 0 ? { kind: "past", mins: d, seg: "past shift" } : d < 0 ? { kind: "leftEarly", mins: -d } : { kind: "exact" };
  }

  const S = new Date(startIso).getTime(), E = new Date(endIso).getTime();
  const I = new Date(rawIn).getTime(),    O = rawOut ? new Date(rawOut).getTime() : null;
  const withinGrace = lateMs > 0 && lateMs <= graceMs;
  // Unpaid lunch (server 2026-11-27): the server's own figure for this punch (lunchDeductionMinutes —
  // dept paid / auto deductible / punched / company minimum), so previews match what approval stores.
  // Older servers without it: the punched lunch inside the window, as before.
  const lunchMs = (a, b) => (p.lunchDeductionMinutes != null ? p.lunchDeductionMinutes * 60000 : lunchOverlapMs(p.lunchBreak, a, b));
  const net = (a, b) => Math.max(0, (b - a - lunchMs(a, b)) / 3600000);
  // Glossary (Carlo 2026-11-27):
  //   Scheduled = the full shift, period (shift start → shift end), whatever the punch times;
  //   With OT   = the full shift plus the real time after the shift end;
  //   Raw       = the real punch with the grace rules — late within grace → shift start, beyond → real;
  //               early clock-out within Early Clock-Out Grace → shift end, beyond → real; early in / late out count.
  const earlyOutMs = (earlyOutMin ?? 20) * 60000;
  const actIn  = withinGrace ? S : I;
  const actOut = O != null && O < E && E - O <= earlyOutMs ? E : O;
  // Punch entirely outside the shift (Scheduled still pays the shift; shown as a hint)
  const outside  = I >= E || (O != null && O <= S);
  return {
    rawIn, rawOut, startIso, endIso, inState, outState, outside,
    shiftTz: zone !== tz ? zone : null, // set only when the shift was entered in another zone
    lunchMin: p.lunchDeductionMinutes != null ? p.lunchDeductionMinutes : Math.round(lunchOverlapMs(p.lunchBreak, rawIn, rawOut) / 60000),
    // What each approval would store (the server's three buttons):
    schedH: net(S, E),                                  // Scheduled = Approve Schedule (full shift)
    otH:    net(S, O != null ? Math.max(O, E) : E),     // With OT   = Approve Schedule + withOT
    actH:   O == null ? null : net(actIn, actOut),      // Raw       = Approve Raw (grace rules)
    actInIso: new Date(actIn).toISOString(), actOutIso: actOut != null ? new Date(actOut).toISOString() : null,
    earlyOutSnapped: actOut !== O,
  };
}

function punchRow(p, isBNC, tz, graceMin, shiftMap, earlyOutMin) {
  if (!isBNC) {
    const st = staffAnalysis(p, tz, graceMin, shiftMap, earlyOutMin);
    const noSched = p.type === "unscheduled" || !st;
    if (!noSched) return staffRow(p, st, tz);
  }
  return punchRowBasic(p, isBNC);
}

/** Staff decision row — default Schedule (Carlo 2026-11-27; no clock-out → Hold) */
function staffRow(p, st, tz) {
  const canS = p.actions?.includes("approve-schedule");
  const canA = p.actions?.includes("approve-raw");
  const i = st.inState, o = st.outState;
  const shiftText = `${fmtTime(st.startIso, tz)} – ${fmtTime(st.endIso, tz)}`;

  const chips = [];
  if (st.outside) chips.push({ kind: "neutral", label: "Outside schedule" });
  else {
    if (i.kind !== "ontime") chips.push(inChip(i));
    const oc = outChip(o);
    if (oc) chips.push(oc);
  }

  let options = [], pick = null, helper = {}, matches = false;
  if (o.kind === "noOut") {
    options = ["hold", "schedule"]; pick = "hold";
    helper  = { hold: "Unpaid until the punch is fixed", schedule: `Pays the full ${shiftText} shift` };
  } else if (i.kind === "ontime" && o.kind === "exact") {
    matches = true;
  } else {
    options = ["schedule", "actual"]; pick = "schedule"; // Glossary: Scheduled = the full shift, period
    const a = ["Pays what was clocked"];
    if (i.kind === "grace") a.push(`grace covers the ${i.mins} late min`);
    if (i.kind === "early") a.push(`includes ${i.mins} early min`);
    if (o.kind === "leftEarly") a.push(st.earlyOutSnapped ? "early clock-out within grace counts to the shift end" : `${o.mins} min early stays unpaid`);
    if (o.kind === "past")  a.push("may count toward OT");
    helper = { actual: a.join(" · "), schedule: `Pays the full ${shiftText} shift` };
  }
  options = options.filter((x) => x === "hold" || (x === "schedule" ? canS : canA));
  if (!matches && !options.includes(pick)) pick = options[0] ?? null;
  if (!matches && options.length === 0) matches = true;

  return {
    rec: p,
    key: p.id,
    kind: "punch",
    staff: st,
    label: p.punchType === "TRAINING" ? "Training" : "Regular",
    windowText: shiftText,
    actInText:  fmtTime(st.rawIn, tz),
    actOutText: st.rawOut ? fmtTime(st.rawOut, tz) : "no clock-out",
    inState: i,
    outState: o,
    chips,
    options, pick, helper, matches,
    matchText: "punches match the schedule",
    lunchMin: st.lunchMin,
    hours: { schedule: st.schedH, actual: st.actH ?? 0, hold: 0 },
    scheduleLabel: "Schedule",
    bulkSchedule: true,
  };
}

function punchRowBasic(p, isBNC) {
  const canS = p.actions?.includes("approve-schedule");
  const canA = p.actions?.includes("approve-raw");
  const sh = Number(p.scheduledHours) || null;
  const h  = Number(p.hours) || 0;
  const noSched = p.noSchedule || p.type === "unscheduled" || !p.scheduleInfo;
  const ins = punchInState(p);

  let options = [], pick = null, helper = {}, chips = [], matches = false;
  if (noSched) {
    options = ["actual"]; pick = "actual";
    helper  = { actual: "No schedule that day · pays what was worked" };
    chips.push({ kind: "neutral", label: "No schedule" });
  } else if (ins?.kind === "late") {
    options = ["actual", "schedule"]; pick = "actual";
    helper  = { actual: "Pays what was worked", schedule: "Pays the full shift" };
    chips.push({ kind: "late", label: ins.mins ? `Late ${ins.mins}m` : "Late" });
  } else if (ins?.kind === "grace") {
    options = ["actual", "schedule"]; pick = "actual"; // Carlo: any late clock-in defaults to Actual
    helper  = { actual: "Grace covers the late minutes · same hours either way", schedule: "Grace covers the late minutes" };
    chips.push({ kind: "grace", label: "Late · grace" });
  } else if (!isBNC && sh && Math.abs(h - sh) * 60 < 1) {
    matches = true;
  } else if (!isBNC && sh && h > sh) {
    options = ["schedule", "actual"]; pick = "schedule";
    helper  = { schedule: "Caps at the scheduled shift", actual: "Pays what was worked" };
  } else {
    options = ["actual", "schedule"]; pick = "actual";
    helper  = { actual: "Pays what was worked", schedule: isBNC ? "Pick the shift to pay" : "Pays the full shift" };
  }
  options = options.filter((o) => (o === "schedule" ? canS : canA));
  if (!matches && !options.includes(pick)) pick = options[0] ?? null;
  if (!matches && options.length === 0) matches = true;

  const sched = p.scheduleInfo?.shiftStart && p.scheduleInfo?.shiftEnd
    ? `${fmtShiftTime(p.scheduleInfo.shiftStart)} – ${fmtShiftTime(p.scheduleInfo.shiftEnd)}` // same formatter as the List page
    : "—";
  return {
    rec: p,
    key: p.id,
    kind: "punch",
    label: p.punchType === "TRAINING" ? "Training" : "Regular",
    windowText: sched,
    actInText: p.timeIn,
    actOutText: p.timeOut,
    inState: ins,
    chips,
    options, pick, helper, matches,
    matchText: "punches match the schedule",
    lunchMin: Math.round(lunchOverlapMs(p.lunchBreak, p.rawTimeIn, p.rawTimeOut) / 60000),
    hours: { schedule: isBNC ? null : sh, actual: h, hold: 0 },
    scheduleLabel: isBNC ? "Pick shift…" : "Schedule",
    bulkSchedule: !isBNC,            // B&C needs the shift picker, one at a time
  };
}

/** Problem chips for a calendar day cell (no "on time" chips) */
function dayCellChips(items, windowMin, graceMin, tz, isBNC, shiftMap, earlyOutMin) {
  const out = [];
  items.forEach((it) => {
    if (it.type === "driver_group") {
      const a = analyzeDriverDay(it, windowMin, graceMin);
      if (a.noAm) out.push({ kind: "missing", label: "No AM run", side: "in" });
      const c1 = inChip(a.inState);
      if (c1 && c1.kind !== "ok") out.push({ ...c1, label: a.entryIdx > 0 ? `${c1.label} · ${a.entry?.segmentType === "regular" ? "Reg" : SEGMENT_LABELS[a.entry?.segmentType] || ""}`.trim() : c1.label, side: "in" });
      if (a.earlyRegular) out.push({ kind: "outline", label: "Early Regular?", side: "in" });
      const c2 = outChip(a.outState);
      if (c2) out.push({ ...c2, side: "out" });
    } else if (it.type !== "leave" && it.type !== "absent" && it.type !== "unsynced") {
      leafsOf(it).forEach((p) => {
        const st = !isBNC && p.type !== "conflict" ? staffAnalysis(p, tz, graceMin, shiftMap, earlyOutMin) : null;
        if (st?.outside) { out.push({ kind: "neutral", label: "Outside schedule", side: "in" }); return; }
        if (st) {
          const c1 = inChip(st.inState);
          if (c1 && c1.kind !== "ok" && st.inState.kind !== "ontime") out.push({ ...c1, side: "in" });
          const c2 = outChip(st.outState);
          if (c2) out.push({ ...c2, side: "out" });
          return;
        }
        const s = punchInState(p);
        if (s?.kind === "late") out.push({ kind: "late", label: s.mins ? `Late ${s.mins}m` : "Late", side: "in" });
        if (s?.kind === "grace") out.push({ kind: "grace", label: "Late · grace", side: "in" });
      });
    }
  });
  return out;
}

/** Radio-style pay option (drawn control, no icon library) */
const PayOption = ({ label, hours, selected, onSelect, disabled }) => (
  <button
    type="button"
    onClick={disabled ? undefined : onSelect}
    disabled={disabled}
    className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md text-xs whitespace-nowrap border transition-colors ${
      selected
        ? "bg-white border-neutral-400 shadow-sm text-neutral-900 dark:bg-neutral-900 dark:border-neutral-500 dark:text-neutral-100"
        : disabled
        ? "border-transparent text-neutral-400 cursor-default"
        : "border-transparent text-neutral-600 hover:bg-white/70 dark:text-neutral-300 dark:hover:bg-neutral-900/60"
    }`}
  >
    <span className={`w-3 h-3 rounded-full border flex items-center justify-center flex-shrink-0 ${selected ? "border-orange-500" : "border-neutral-400"}`}>
      {selected && <span className="w-1.5 h-1.5 rounded-full bg-orange-500" />}
    </span>
    <span className="font-semibold">{label}</span>
    {hours != null && <span className="font-bold">{fmtH(hours)}</span>}
  </button>
);

const OPTION_LABEL = { schedule: "Schedule", actual: "Actual", hold: "Hold" };

const LegendRow = ({ title, children }) => (
  <div className="flex items-center gap-x-4 gap-y-1.5 flex-wrap">
    <span className="w-16 text-xs font-semibold text-neutral-700 dark:text-neutral-300">{title}</span>
    {children}
  </div>
);
const LegendItem = ({ chip, kind, text }) => (
  <span className="inline-flex items-center gap-1.5 text-xs text-neutral-500">
    <Chip kind={kind}>{chip}</Chip> {text}
  </span>
);

/** Clock-in text coloured by its state: green on time/early · orange within grace · red beyond grace / no AM run */
const IN_TONE = {
  ontime: "text-green-700 dark:text-green-400",
  early:  "text-green-700 dark:text-green-400",
  grace:  "text-orange-600 dark:text-orange-400",
  late:   "text-red-600 dark:text-red-400",
  noAm:   "text-red-600 dark:text-red-400",
};
const ClockInText = ({ state, text, muted, fallbackBold }) => {
  if (muted) return <span>{text}</span>;
  if (!state) return fallbackBold ? <strong className="text-neutral-900 dark:text-neutral-100">{text}</strong> : <span>{text}</span>;
  return <strong className={IN_TONE[state.kind] || "text-neutral-900 dark:text-neutral-100"}>{text}</strong>;
};

/** How a decided record was approved, from the server: "Scheduled · Whole Day 2" · "Raw" · "Edit". Older approvals: null. */
const modeLabel = (rec) => {
  const m = rec?.approvalMode;
  if (m === "schedule") return `Scheduled${rec.approvedShift?.shiftName ? ` · ${rec.approvedShift.shiftName}` : ""}`;
  if (m === "raw") return "Raw";
  if (m === "edit") return "Edit";
  return null;
};
const NO_SHIFT_MSG = "No shift found for this day. Add the shift first, then approve. Raw, Edit and Exclude still work.";

/**
 * For a decided row: which option was paid. The server doesn't say, so:
 *   1) the option approved from this page this session (row.approvedMode), else
 *   2) the nearest of Schedule/Actual hours — a tie (same hours either way) shows Actual, the default.
 */
const paidMode = (row) => {
  if (row.rec?.approvalMode) return row.rec.approvalMode === "schedule" ? "schedule" : "actual";
  if (row.approvedMode) return row.approvedMode;
  if (row.hours.schedule == null) return "actual";
  const h = Number(row.rec.hours) || 0;
  return Math.abs(h - row.hours.schedule) < Math.abs(h - (row.hours.actual ?? Infinity)) ? "schedule" : "actual";
};

/**
 * Driver day, all segments decided: the times actually paid (same rules as the server):
 *   start — window start (Schedule, within grace, or early); the real clock-in only on Actual beyond grace
 *   end   — window end (Schedule); the real clock-out only on Actual for the last segment
 */
function paidSpan(rows, a) {
  const segs = rows.filter((r) => r.kind === "segment" && r.rec.localStatus && r.rec.localStatus !== "excluded" && !r.missed);
  if (!segs.length) return null;
  const f = segs[0], l = segs[segs.length - 1];
  let inIso = f.rec.segmentStartIso;
  if (f.inState?.kind === "late" && paidMode(f) === "actual" && a.rawIn) inIso = a.rawIn;
  let outIso = l.rec.segmentEndIso;
  if (l.outState && l.outState.kind !== "noOut" && paidMode(l) === "actual" && a.rawOut) outIso = a.rawOut;
  return { inIso, outIso };
}

/**
 * Everything the calendar cell, the day panel, the summary and the Overtime strip need for one day.
 * ctx = { picks, tz, isBNC, graceMin, windowMin }
 */
function buildDayModel(d, iso, ctx) {
  if (!d) return null;
  const { picks, tz, isBNC, graceMin, windowMin } = ctx;
  const rows = [];
  const banners = [];
  let driver = null;
  let staff  = null;   // first Staff (Regular-only) punch row of the day, for the header
  const g = graceMin != null ? `${graceMin}-min grace period` : "grace period";

  d.items.forEach((it) => {
    if (it.type === "driver_group") {
      const a = analyzeDriverDay(it, windowMin, graceMin);
      driver = { a, segments: it.segments.length };
      it.segments.forEach((seg, i) => rows.push(segmentRow(seg, i, it.segments.length, a, tz, graceMin)));
      const s = a.inState, o = a.outState;
      const firstId = it.segments[0]?.id, lastId = it.segments[it.segments.length - 1]?.id;
      const entryId = it.segments[a.entryIdx]?.id;
      const entryLabel = SEGMENT_LABELS[a.entry?.segmentType] || "the first segment";
      const bStart = banners.length;
      if (a.noAm) banners.push({ rowId: firstId, kind: "missing", chip: "No AM run", strong: "The AM run didn't happen.", text: ` First punch was ${fmtTime(a.rawIn, tz)}, after the AM window had closed. This isn't lateness for AM.` });
      if (a.entryIdx > 0 && s?.kind === "late") {
        banners.push({ rowId: entryId, kind: "late", chip: `Late ${s.mins}m`, strong: `Clocked in at ${fmtTime(a.rawIn, tz)}, ${s.mins} min after ${entryLabel} started.`, text: ` Past the ${g}.` });
      } else if (a.entryIdx > 0 && s?.kind === "grace") {
        banners.push({ rowId: entryId, kind: "grace", chip: `Late ${s.mins}m · grace`, strong: `Clocked in ${s.mins} min after ${entryLabel} started,`, text: ` inside the ${g}, so it's still paid from the window start.` });
      } else if (s?.kind === "late" && a.earlyRegular) {
        const am = it.segments[0];
        banners.push({
          kind: "late", chip: `Late ${s.mins}m`,
          strong: `Clocked in at ${fmtTime(a.rawIn, tz)}, ${s.mins} min after the AM window opened.`,
          text: ` That's far past grace and ${a.earlyRegular.minsBefore} min before Regular starts, so it's most likely an early Regular clock-in, not an AM run.`,
          action: !am.localStatus ? { label: "Exclude as early Regular clock-in", recId: am.id, reason: "early_regular" } : null,
        });
      } else if (s?.kind === "late") {
        banners.push({ kind: "late", chip: `Late ${s.mins}m`, strong: `Clocked in ${s.mins} min late,`, text: ` past the ${g}.` });
      }
      if (a.entryIdx === 0 && s?.kind === "grace") banners.push({ kind: "grace", chip: `Late ${s.mins}m · grace`, strong: `Clocked in ${s.mins} min late,`, text: ` inside the ${g}, so it's still paid from the window start.` });
      if (o?.kind === "noOut") banners.push({ kind: "missing", chip: "No clock-out", strong: "No clock-out.", text: " Ask for a correction, or pay the window." });
      if (o?.kind === "past")  banners.push({ kind: "past", chip: `+${o.mins}m ${o.seg || "past window"}`, strong: `${SEGMENT_LABELS[a.last?.segmentType] || "Last segment"} ran ${o.mins} min long.`, text: ` Clocked out ${fmtTime(a.rawOut, tz)} against a ${fmtTime(a.last?.segmentEndIso, tz)} window.` });
      if (o?.kind === "leftEarly") banners.push({ kind: "early", chip: `Left ${o.mins}m early`, strong: `Clocked out at ${fmtTime(a.rawOut, tz)},`, text: ` ${o.mins} min before the ${SEGMENT_LABELS[a.last?.segmentType] || "last"} window ended.` });
      // Clock-out banners (no clock-out, past window, left early) belong to the last segment; the rest to the first
      banners.slice(bStart).forEach((b) => {
        if (b.rowId) return;
        const outSide = b.kind === "past" || b.kind === "early" || b.chip === "No clock-out";
        b.rowId = outSide ? lastId : firstId;
      });
    } else if (it.type === "leave" || it.type === "unsynced" || it.type === "absent") {
      if (it.type !== "absent") rows.push({ rec: it, key: it.id, kind: it.type });
    } else {
      leafsOf(it).forEach((p) => {
        if (p.type === "conflict") { rows.push({ rec: p, key: p.id, kind: "conflict" }); return; }
        const row = punchRow(p, isBNC, tz, graceMin, ctx.shiftMap, ctx.earlyOutMin);
        rows.push(row);
        if (row.staff) {
          const st = row.staff, i = st.inState, o = st.outState;
          if (!staff) staff = row;
          if (i.kind === "late")  banners.push({ rowId: p.id, kind: "late", chip: `Late ${i.mins}m`, strong: `Clocked in at ${fmtTime(st.rawIn, tz)}, ${i.mins} min after the shift started.`, text: ` Past the ${g}.` });
          if (i.kind === "grace") banners.push({ rowId: p.id, kind: "grace", chip: `Late ${i.mins}m · grace`, strong: `Clocked in ${i.mins} min late,`, text: ` inside the ${g}, so it's still paid from ${fmtTime(st.startIso, tz)}.` });
          if (o.kind === "noOut") banners.push({ rowId: p.id, kind: "missing", chip: "No clock-out", strong: "No clock-out.", text: " Ask for a correction, or pay to the shift end." });
          if (o.kind === "past")  banners.push({ rowId: p.id, kind: "past", chip: `+${o.mins}m past shift`, strong: `Stayed ${o.mins} min past the shift.`, text: ` Clocked out ${fmtTime(st.rawOut, tz)} against a ${fmtTime(st.endIso, tz)} shift end.` });
          if (o.kind === "leftEarly") banners.push({ rowId: p.id, kind: "early", chip: `Left ${o.mins}m early`, strong: `Clocked out at ${fmtTime(st.rawOut, tz)},`, text: ` ${o.mins} min before the shift ended.` });
        } else {
          if (row.inState?.kind === "late")  banners.push({ rowId: p.id, kind: "late", chip: row.chips[0]?.label, strong: "Clocked in late,", text: ` past the ${g}.` });
          if (row.inState?.kind === "grace") banners.push({ rowId: p.id, kind: "grace", chip: "Late · grace", strong: "Clocked in late,", text: ` inside the ${g}, so it's still paid from the shift start.` });
        }
      });
    }
  });

  rows.forEach((r) => { const m = ctx.approvedModes?.[r.rec.id]; if (m) r.approvedMode = m; });
  const decisionRows = rows.filter((r) => r.kind === "segment" || r.kind === "punch");
  const effPick = (r) => picks[r.rec.id] ?? r.pick;
  // What each row pays: approved → server's hours; pending → the chosen option; excluded → 0
  const payOf = (r) => {
    const st = r.rec.localStatus;
    if (st === "excluded" || r.rec.isFixedHours) return 0;
    if (st) return r.rec.actualHours ?? (Number(r.rec.hours) || 0); // stored paid hours (lunch off)
    if (r.matches) return r.hours.schedule ?? r.hours.actual ?? 0;
    return r.hours[effPick(r)] ?? 0;
  };
  const parts   = decisionRows.filter((r) => r.rec.localStatus !== "excluded").map(payOf);
  const leaveH  = rows.filter((r) => r.kind === "leave").reduce((s, r) => s + (r.rec.payableHours ?? r.rec.hours ?? 0), 0);
  const pending = decisionRows.filter((r) => !r.rec.localStatus && !r.rec.isFixedHours);
  const approvedH = decisionRows.filter((r) => r.rec.localStatus && r.rec.localStatus !== "excluded").reduce((s, r) => s + payOf(r), 0) + leaveH;
  const waitingH  = pending.reduce((s, r) => s + (effPick(r) === "hold" && !r.matches ? 0 : payOf(r)), 0);
  // Hours paying Driver PM on Actual would add over the current pick (for the Overtime strip)
  const pmExtra = pending
    .filter((r) => r.kind === "segment" && r.outState?.kind === "past" && effPick(r) === "schedule")
    .reduce((s, r) => s + Math.max(0, (r.hours.actual ?? 0) - (r.hours.schedule ?? 0)), 0);

  const span = driver && pending.length === 0 ? paidSpan(rows, driver.a) : null;

  return {
    rows, banners, driver, staff, effPick, payOf, span,
    paying: parts.reduce((s, x) => s + x, 0) + leaveH,
    parts, pending, approvedH, waitingH, pmExtra,
    clocked: clockedHours(d.items),
    lunchMin: dayLunchMinutes(d.items),
    lunchLines: rows
      .filter((r) => (r.kind === "segment" || r.kind === "punch") && r.lunchMin > 0 && r.rec.lunchBreak)
      .map((r) => ({
        key: r.key,
        chip: `Lunch ${r.lunchMin}m`,
        text: `Lunch ${fmtTime(r.rec.lunchBreak.start, tz)} → ${fmtTime(r.rec.lunchBreak.end, tz)} (${r.lunchMin} min)`,
        where: r.kind === "segment" ? `deducted from ${r.label}` : "deducted from this punch",
      })),
    flags: dayCellChips(d.items, windowMin, graceMin, tz, isBNC, ctx.shiftMap, ctx.earlyOutMin),
    leaves: rows.filter((r) => r.kind === "leave").length,
    total: decisionRows.filter((r) => !r.rec.isFixedHours).length,
    weekend: isoWeekday(iso) >= 5,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// REDESIGN (2026-11-27, docs/BizBuddy-cutoff-review.html): layout helpers
// ─────────────────────────────────────────────────────────────────────────────
const WEEKDAYS_SUN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** 0 = Sun … 6 = Sat */
const isoDowSun = (iso) => (isoWeekday(iso) + 1) % 7;
/** "YYYY-MM-DD" → "Thu 5" */
const fmtCellDay = (iso) => `${WEEKDAYS_SUN[isoDowSun(iso)]} ${Number(iso.slice(8, 10))}`;
/** 470 → "7h 50m", 15 → "15m" */
const fmtDur = (mins) => {
  const m = Math.round(Math.abs(mins || 0));
  const h = Math.floor(m / 60), r = m % 60;
  return h ? `${h}h${r ? ` ${r}m` : ""}` : `${r}m`;
};
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
const VIEW_KEY = "bb.cutoffReview.view";  // "calendar" | "list" — per person, this browser
const OPEN_KEY = "bb.cutoffReview.open";  // "inline" | "side"
const readPref = (key, fallback, allowed) => {
  try { const v = localStorage.getItem(key); return allowed.includes(v) ? v : fallback; } catch { return fallback; }
};
const writePref = (key, v) => { try { localStorage.setItem(key, v); } catch { /* private mode */ } };

/**
 * The day can use the simple panel (timeline + one decision) when it has exactly one Regular/Training
 * staff punch with a known shift — the 8-hour case the design was drawn for. Everything else
 * (Driver/Aide, B&C, several punches, leave, conflicts, fixed hours, no schedule) keeps the
 * detailed rows until phase 2.
 */
const simpleRowOf = (m) => {
  if (!m || m.driver) return null;
  if (m.rows.some((x) => x.kind === "leave" || x.kind === "unsynced" || x.kind === "conflict")) return null;
  const dec = m.rows.filter((x) => x.kind === "segment" || x.kind === "punch");
  if (dec.length !== 1) return null;
  const r = dec[0];
  if (r.kind !== "punch" || !r.staff || r.rec.isFixedHours) return null;
  return r;
};

/** Hours "Approve with OT" would store for a simple day (lunch off) — the OT test uses this, not the
 *  clocked hours (Nov 25: 8.08h clocked but 7.08h paid → no OT). Other days: clocked hours. */
const withOtHoursOf = (m) => simpleRowOf(m)?.staff?.otH ?? m?.clocked ?? 0;

/** Clock-in note: "late 7h 48m" · "late 3m · grace" · "12m early" · "on time" */
const inNote = (s) => {
  if (!s) return { text: "", tone: "text-neutral-500" };
  if (s.kind === "late")  return { text: `late ${fmtDur(s.mins)}`, tone: "text-red-600 dark:text-red-400" };
  if (s.kind === "grace") return { text: `late ${s.mins}m · grace`, tone: "text-amber-700 dark:text-amber-400" };
  if (s.kind === "early") return { text: `${fmtDur(s.mins)} early`, tone: "text-green-700 dark:text-green-400" };
  return { text: "on time", tone: "text-green-700 dark:text-green-400" };
};
const outNote = (s) => {
  if (!s) return { text: "", tone: "text-neutral-500" };
  if (s.kind === "noOut")     return { text: "no clock-out", tone: "text-red-600 dark:text-red-400" };
  if (s.kind === "past")      return { text: `${fmtDur(s.mins)} past shift`, tone: "text-orange-700 dark:text-orange-400" };
  if (s.kind === "leftEarly") return { text: `left ${fmtDur(s.mins)} early`, tone: "text-neutral-600 dark:text-neutral-400" };
  return { text: "on time", tone: "text-neutral-500" };
};

const STATUS_DOT = {
  pending:  "bg-amber-500",
  conflict: "bg-red-500",
  approved: "bg-green-600",
  excluded: "bg-neutral-400",
  leave:    "bg-blue-500",
  unsynced: "bg-amber-300",
  off:      "hidden",
};
const STATUS_PILL = {
  pending:  { label: "To review", cls: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300" },
  conflict: { label: "Punch vs leave", cls: "bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300" },
  approved: { label: "Approved", cls: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300" },
  excluded: { label: "Excluded", cls: "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300" },
  leave:    { label: "Leave", cls: "bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300" },
  unsynced: { label: "Not synced", cls: "bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300" },
  off:      { label: "No punches", cls: "bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400" },
};

/** Two-option segmented control (List | Calendar, Side panel | Inline) */
const Segmented = ({ options, value, onChange, label }) => (
  <div role="group" aria-label={label} className="inline-flex p-0.5 gap-0.5 rounded-lg bg-neutral-100 dark:bg-neutral-800">
    {options.map((o) => (
      <button
        key={o.value}
        type="button"
        aria-pressed={value === o.value}
        title={o.title}
        onClick={() => onChange(o.value)}
        className={`h-8 px-3 rounded-md text-sm font-semibold inline-flex items-center gap-1.5 transition-colors ${
          value === o.value
            ? "bg-white text-neutral-900 shadow-sm dark:bg-neutral-900 dark:text-neutral-100"
            : "text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
        }`}
      >
        {o.icon}{o.label}
      </button>
    ))}
  </div>
);

const Kbd = ({ children }) => (
  <kbd className="inline-flex items-center justify-center min-w-[1.5rem] h-6 px-1.5 rounded-md border border-neutral-300 border-b-2 bg-white font-sans text-[11px] font-semibold text-neutral-700 dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-200">{children}</kbd>
);

/** "Shortcuts" — a small trigger that opens a tidy list of the day panel's keys */
const ShortcutsHint = ({ isDaily }) => {
  const keys = [
    { k: ["A"], t: isDaily ? "Approve (with OT when over 8h)" : "Approve" },
    ...(isDaily ? [{ k: ["R"], t: "No OT" }] : []),
    { k: ["E"], t: "Exclude" },
    { k: ["U"], t: "Undo / reset to pending" },
    { k: ["←", "→"], t: "Previous / next day" },
  ];
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="inline-flex items-center gap-1.5 rounded text-xs font-medium text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-300">
          <Keyboard className="w-3.5 h-3.5" /> Shortcuts
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-3">
        <p className="text-[11px] font-bold uppercase tracking-wide text-neutral-500 mb-2">Keyboard shortcuts</p>
        <ul className="space-y-1.5">
          {keys.map((x) => (
            <li key={x.t} className="flex items-center justify-between gap-3 text-sm text-neutral-700 dark:text-neutral-200">
              <span>{x.t}</span>
              <span className="inline-flex gap-1">{x.k.map((c) => <Kbd key={c}>{c}</Kbd>)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2.5 text-[11px] text-neutral-400">Works when a day is open and you're not typing.</p>
      </PopoverContent>
    </Popover>
  );
};

/**
 * BB-141 quick view: a small thumbnail of a punch's face photo right in the day panel.
 * The 5-minute link is fetched when the thumbnail shows (never stored); clicking opens the
 * full photo on top of the page (FacePhotoViewer). Hidden-after-approval / expired photos
 * show the reason instead of the image.
 */
function FaceThumb({ photo, label, token, onOpen, blockedText }) {
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!photo?.id || !token || blockedText) return undefined;
    let cancelled = false;
    setUrl(null); setFailed(false);
    fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/face-photos/${encodeURIComponent(photo.id)}/url`, {
      headers: { Authorization: `Bearer ${token}` }, cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => { if (!cancelled) setUrl(j?.data?.url || null); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [photo?.id, token, blockedText]);

  return (
    <button
      type="button"
      onClick={blockedText ? undefined : onOpen}
      disabled={!!blockedText}
      title={blockedText || `View the ${label.toLowerCase()} photo`}
      className="group flex flex-col items-center gap-1 disabled:cursor-not-allowed"
    >
      <span className="w-16 h-16 rounded-md overflow-hidden border border-neutral-200 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center group-hover:ring-2 group-hover:ring-orange-300 group-disabled:ring-0">
        {blockedText || failed ? (
          <Camera className="w-5 h-5 text-neutral-400" />
        ) : url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt={`${label} photo`} className="w-full h-full object-cover" onError={() => setFailed(true)} />
        ) : (
          <Loader2 className="w-4 h-4 animate-spin text-neutral-400" />
        )}
      </span>
      <span className="text-[11px] font-semibold text-neutral-700 dark:text-neutral-300">{label}</span>
      {blockedText && <span className="text-[10px] text-neutral-400 max-w-[5rem] leading-tight text-center">{blockedText}</span>}
    </button>
  );
}

/**
 * Employee search with the filters inside it: click the box to pick "Has OT" / "To review",
 * or type a name, email or employee ID. Active filters show as small tags in the box.
 */
function EmployeeSearch({ value, onChange, total, filters }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const inputRef = useRef(null);
  const active = filters.filter((f) => f.on);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div
          ref={wrapRef}
          onClick={() => { inputRef.current?.focus(); setOpen(true); }}
          className="flex items-center flex-wrap gap-1.5 min-h-9 px-2.5 py-1 rounded-md border border-neutral-300 bg-white cursor-text focus-within:ring-2 focus-within:ring-orange-200 focus-within:border-orange-400 dark:border-neutral-700 dark:bg-neutral-900 dark:focus-within:ring-orange-900"
        >
          <Search className="w-3.5 h-3.5 text-neutral-400 flex-shrink-0" />
          {active.map((f) => (
            <span key={f.key} className="inline-flex items-center gap-1 h-6 pl-2 pr-1 rounded-full bg-orange-700 text-white text-[11px] font-semibold dark:bg-orange-600">
              {f.label}
              <button type="button" aria-label={`Remove ${f.label}`} onClick={(e) => { e.stopPropagation(); f.set(false); }} className="w-4 h-4 rounded-full inline-flex items-center justify-center hover:bg-white/20">
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
          <input
            ref={inputRef}
            value={value}
            onChange={(e) => { onChange(e.target.value); setOpen(true); }}
            onFocus={() => setOpen(true)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
              if (e.key === "Backspace" && !value && active.length) active[active.length - 1].set(false);
            }}
            placeholder={active.length ? "" : `Search ${total} employees`}
            aria-label="Search employees"
            className="flex-1 min-w-[6rem] h-7 bg-transparent text-sm outline-none placeholder:text-neutral-400"
          />
          {(value || active.length > 0) && (
            <button type="button" aria-label="Clear" onClick={(e) => { e.stopPropagation(); onChange(""); filters.forEach((f) => f.set(false)); }} className="text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        className="w-[var(--radix-popover-trigger-width)] min-w-[16rem] p-1.5"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => { if (wrapRef.current?.contains(e.target)) e.preventDefault(); }}
      >
        <p className="px-2 pt-1 pb-1.5 text-[10px] font-bold uppercase tracking-wide text-neutral-500">Show only</p>
        {filters.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => { f.set(!f.on); inputRef.current?.focus(); }}
            className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-md text-left hover:bg-neutral-50 dark:hover:bg-neutral-800"
          >
            <span className={`w-4 h-4 rounded border flex items-center justify-center flex-shrink-0 ${f.on ? "bg-orange-700 border-orange-700 dark:bg-orange-600 dark:border-orange-600" : "border-neutral-300 dark:border-neutral-600"}`}>
              {f.on && <Check className="w-3 h-3 text-white" strokeWidth={3} />}
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-semibold text-neutral-800 dark:text-neutral-100">{f.label}</span>
              <span className="block text-[11px] text-neutral-500">{f.hint}</span>
            </span>
            <span className="text-xs text-neutral-500">{f.count}</span>
          </button>
        ))}
        <p className="px-2 pt-2 pb-1 mt-1 border-t border-neutral-100 dark:border-neutral-800 text-[11px] text-neutral-400">Or type a name, email or employee ID</p>
      </PopoverContent>
    </Popover>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN COMPONENT
// ─────────────────────────────────────────────────────────────────────────────
export default function CutoffReviewCalendar({ cutoffId }) {
  const router = useRouter();
  const r = useCutoffReview(cutoffId);
  const {
    token, cutoff, isLoading,
    mergedEmployees, companyTimezone: tz, isBNC,
    otBasis, dailyOtThresholdHours, cutoffOtThresholdHours, otBlocks, localOTBlockStatus, refreshingOT,
    doOTBlock, handleApproveSchedule, requestApproveRaw, doReset, doConflict, refreshOTBlocks, facePhotos,
    refreshApprovals, getDepartmentName, gracePeriodMinutes, earlyClockInGraceMinutes, earlyClockOutGraceMinutes, shiftByTimeLog,
  } = r;

  // Sync (job with live steps): admins only; while it runs every action on this cutoff is paused (server: 409 SYNC_IN_PROGRESS)
  const { isAdmin } = useAccountRole();
  const [syncRunning, setSyncRunning] = useState(false);
  const PAUSED = PREVIEW || syncRunning;
  const PAUSE_TIP = syncRunning ? "Paused until sync finishes" : PREVIEW_TIP;


  const [selectedId, setSelectedId] = useState(null);
  const [selectedDay, setSelectedDay] = useState(null); // isoDate; null = closed (Inline)
  const [search, setSearch] = useState("");
  const [otOnly, setOtOnly] = useState(false);
  const [openOnly, setOpenOnly] = useState(false);
  const [view, setView] = useState("calendar");   // in-page: "calendar" | "list" (this employee's days)
  const [openIn, setOpenIn] = useState("inline"); // "inline" | "side"
  const [showDetail, setShowDetail] = useState(false); // simple day → show the detailed rows
  const [busy, setBusy] = useState(false);
  const [lastAction, setLastAction] = useState(null); // { text, recId }
  const [shiftPick, setShiftPick] = useState(null);   // { iso, row, kind, shifts } — multi-shift day, Scheduled needs a pick
  const [hintDismissed, setHintDismissed] = useState({}); // { [empId]: true }

  // Switching cutoffs (header switcher) keeps this component mounted: start the new period clean
  useEffect(() => {
    setSelectedDay(null);
    setShowDetail(false);
    setLastAction(null);
  }, [cutoffId]);

  useEffect(() => {
    setView(readPref(VIEW_KEY, "calendar", ["calendar", "list"]));
    setOpenIn(readPref(OPEN_KEY, "inline", ["inline", "side"]));
  }, []);
  const changeView = (v) => { setView(v); writePref(VIEW_KEY, v); };
  const changeOpenIn = (v) => { setOpenIn(v); writePref(OPEN_KEY, v); };

  const isOpenPeriod = (cutoff?.status || "open") === "open";
  const blockStatus = (b) => localOTBlockStatus[b.id] || b.status;
  const otHoursOf = (b) => Number(b.breakdown?.otHours ?? b.otHours) || 0;
  const isCutoffBasis = otBasis === "cutoff";
  const isDaily = otBasis === "daily" || (!otBasis && isBNC);
  const dailyThr = Number(dailyOtThresholdHours ?? 8);

  // ── Period days + calendar weeks (Sun–Sat; the server sends no work-week start yet) ──
  const periodDays = useMemo(
    () => enumeratePeriodDays(cutoff?.periodStart, cutoff?.periodEnd, tz),
    [cutoff?.periodStart, cutoff?.periodEnd, tz]
  );
  const labelByIso = useMemo(() => Object.fromEntries(periodDays.map((d) => [d.isoDate, d.label])), [periodDays]);
  const weeks = useMemo(() => {
    if (!periodDays.length) return [];
    const first = periodDays[0].isoDate;
    const last  = periodDays[periodDays.length - 1].isoDate;
    let cur = isoAddDays(first, -isoDowSun(first));
    const end = isoAddDays(last, 6 - isoDowSun(last));
    const out = [];
    while (cur <= end) {
      const week = [];
      for (let i = 0; i < 7; i++) { week.push(cur); cur = isoAddDays(cur, 1); }
      out.push(week);
    }
    return out;
  }, [periodDays]);

  // ── Employees: per-employee day counts + OT to decide ────────────────────
  const employees = useMemo(() => {
    return mergedEmployees.map((emp) => {
      const blocks = emp.otBlocks || [];
      const pendingOT  = blocks.filter((b) => blockStatus(b) === "pending");
      let worked = 0, decided = 0, toReview = 0;
      periodDays.forEach((pd) => {
        const d = dayInfo(emp, pd.label);
        if (!d.leafs.length) return;
        worked += 1;
        if (d.status === "pending" || d.status === "conflict") toReview += 1;
        else decided += 1;
      });
      return {
        ...emp,
        worked, decided, toReview,
        clockedTotal: clockedHours(emp.records),
        pendingOTBlocks: pendingOT,
        pendingOTHours: pendingOT.reduce((s, b) => s + otHoursOf(b), 0),
      };
    }).sort((a, b) =>
      (b.pendingOTBlocks.length > 0) - (a.pendingOTBlocks.length > 0) ||
      (b.toReview > 0) - (a.toReview > 0) ||
      a.name.localeCompare(b.name)
    );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mergedEmployees, localOTBlockStatus, periodDays]);

  const visibleEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) =>
      (!q || e.name.toLowerCase().includes(q) || (e.email || "").toLowerCase().includes(q) || String(e.employeeCode || "").toLowerCase().includes(q)) &&
      (!otOnly || e.pendingOTHours > 0 || (e.otBlocks || []).length > 0) &&
      (!openOnly || e.toReview > 0)
    );
  }, [employees, search, otOnly, openOnly]);

  const emp = employees.find((e) => e.id === selectedId) || visibleEmployees[0] || null;

  const days = useMemo(() => {
    if (!emp) return {};
    return Object.fromEntries(periodDays.map((d) => [d.isoDate, dayInfo(emp, d.label)]));
  }, [emp, periodDays]);

  // ── Overtime (server blocks only) ────────────────────────────────────────
  const ruleLabel = otBasis === "cutoff" ? `Cutoff ${cutoffOtThresholdHours ?? "—"}h`
    : otBasis === "weekly" ? "Weekly (not calculated yet)"
    : otBasis === "daily" ? `Daily ${dailyThr}h`
    : null;
  const periodBlock = isCutoffBasis ? (emp?.otBlocks?.[0] ?? null) : null;
  const blockByIso = useMemo(() => {
    if (isCutoffBasis || !emp) return {};
    return Object.fromEntries((emp.otBlocks || []).map((b) => [String(b.date).slice(0, 10), b]));
  }, [emp, isCutoffBasis]);

  // ── Day models ───────────────────────────────────────────────────────────
  const [picks, setPicks] = useState({});
  const [approvedModes, setApprovedModes] = useState({});
  const [bulkBusy, setBulkBusy] = useState(false);
  const todayIso = todayIsoIn(tz);

  const dayModels = useMemo(() => {
    const ctx = { picks, approvedModes, tz, isBNC, graceMin: gracePeriodMinutes, windowMin: earlyClockInGraceMinutes, shiftMap: shiftByTimeLog, earlyOutMin: earlyClockOutGraceMinutes ?? 20 };
    return Object.fromEntries(periodDays.map((pd) => [pd.isoDate, buildDayModel(days[pd.isoDate], pd.isoDate, ctx)]));
  }, [periodDays, days, picks, approvedModes, tz, isBNC, gracePeriodMinutes, earlyClockInGraceMinutes, earlyClockOutGraceMinutes, shiftByTimeLog]);
  const dayModel = selectedDay ? dayModels[selectedDay] || null : null;

  const workIsos = useMemo(() => periodDays.map((d) => d.isoDate).filter((iso) => days[iso] && days[iso].status !== "off"), [periodDays, days]);
  const reviewIsos = useMemo(() => workIsos.filter((iso) => days[iso].status === "pending" || days[iso].status === "conflict"), [workIsos, days]);

  // Select the first day to review when the employee changes (Inline starts open on it too)
  useEffect(() => {
    if (!emp || !periodDays.length) return;
    if (selectedDay && labelByIso[selectedDay]) return;
    setSelectedDay(reviewIsos[0] || workIsos[0] || null);
  }, [emp?.id, periodDays]); // eslint-disable-line react-hooks/exhaustive-deps

  // Employee totals (Approved · Waiting · OT to decide · Clocked)
  const totals = useMemo(() => {
    const t = { approved: 0, waiting: 0, clocked: 0, daysLogged: 0, leaves: 0, toReview: 0 };
    Object.values(dayModels).forEach((m) => {
      if (!m) return;
      t.approved += m.approvedH; t.waiting += m.waitingH; t.clocked += m.clocked;
      t.leaves += m.leaves;
      if (m.clocked > 0) t.daysLogged += 1;
      if (m.pending.length > 0) t.toReview += 1;
    });
    return t;
  }, [dayModels]);

  // Header: OT to decide (hours of pending blocks) · days left to review (all employees)
  const headerOT    = employees.reduce((s, e) => s + e.pendingOTHours, 0);
  const headerLeft  = employees.reduce((s, e) => s + e.toReview, 0);

  // ── "The shift on file may be wrong" (≥70% of days late by about the same amount, ≥3h) ──
  const shiftHint = useMemo(() => {
    const lates = [];
    let worked = 0;
    Object.values(dayModels).forEach((m) => {
      const row = simpleRowOf(m);
      if (!row) return;
      worked += 1;
      if (row.staff.inState.kind === "late") lates.push(row.staff.inState.mins);
    });
    if (worked < 3 || !lates.length) return null;
    const sorted = [...lates].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    if (median < 180) return null;
    const near = lates.filter((x) => Math.abs(x - median) <= 30).length;
    if (near / worked < 0.7) return null;
    return { hours: Math.round(median / 60), near, worked };
  }, [dayModels]);

  // ── Clean days: pending, one staff punch, not late beyond grace, has a clock-out, no OT ──
  const cleanIsos = useMemo(() => reviewIsos.filter((iso) => {
    const m = dayModels[iso];
    const row = simpleRowOf(m);
    if (!row || row.rec.localStatus) return false;
    if (row.staff.inState.kind === "late" || row.staff.outState.kind === "noOut" || row.staff.outside) return false;
    if (!row.rec.actions?.includes("approve-schedule")) return false;
    if (row.rec.shiftsKnown && (row.rec.availableShifts || []).length !== 1) return false; // no shift, or a shift pick needed
    if (blockByIso[iso]) return false;
    if (isDaily && withOtHoursOf(m) > dailyThr + 0.005) return false;
    return true;
  }), [reviewIsos, dayModels, blockByIso, isDaily, dailyThr]);

  // ─────────────────────────────────────────────────────────────────────────
  // ACTIONS
  // ─────────────────────────────────────────────────────────────────────────
  const API = process.env.NEXT_PUBLIC_API_URL;
  const authJson = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  const choose = (recId, opt) => setPicks((p) => ({ ...p, [recId]: opt }));
  const clearPick = (recId) => setPicks((p) => { const n = { ...p }; delete n[recId]; return n; });

  /** Next day to review after `iso` (wraps), or null */
  const nextReviewAfter = (iso, exclude = iso) => {
    const left = reviewIsos.filter((x) => x !== exclude);
    return left.find((x) => x > iso) || left[0] || null;
  };
  const advanceFrom = (iso) => {
    const next = nextReviewAfter(iso);
    setShowDetail(false);
    setSelectedDay(next || iso);
  };
  const moveDay = (step) => {
    if (!workIsos.length) return;
    const i = selectedDay ? workIsos.indexOf(selectedDay) : -1;
    const n = i === -1 ? 0 : Math.max(0, Math.min(workIsos.length - 1, i + step));
    setShowDetail(false);
    setSelectedDay(workIsos[n]);
  };

  /** The day's OT block straight from the server (re-read after an approval; the server
   *  recomputes OT in the background, so it may take a moment to appear). */
  const findDayBlock = async (empId, iso, tries = 4) => {
    for (let i = 0; i < tries; i++) {
      if (i) await sleep(700);
      try {
        const res = await fetch(`${API}/api/cutoff-periods/${cutoffId}/approvals`, { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) return null;
        const data = await res.json();
        const b = (data.otBlocks || []).find((x) => x.userId === empId && String(x.date).slice(0, 10) === iso);
        if (b) return b;
      } catch { return null; }
    }
    return null;
  };

  /**
   * One decision for a simple day — the server's buttons (2026-11-27), unpaid lunch taken off by the server:
   *   "ot"      With OT  = Approve Schedule + withOT, then approve the day's OT block (> 8h)
   *   "reg"     No OT    = Approve Schedule (and decline an OT block if one shows up)
   *   "approve" Approve  = Approve Schedule (day not over 8h / Cutoff basis)
   *   "raw"     Raw      = Approve Raw; any OT block stays pending to decide on the approved day
   * Two calls until the per-day OT ticket ships (docs/server-request-ot-day-decisions.md).
   */
  const decideDay = async (iso, row, kind, shiftId = null) => {
    if (PAUSED || busy || !emp) return;
    const empId = emp.id;
    // Scheduled needs the day's shift: several → pick one first (SHIFT_REQUIRED); none → refused (NO_SHIFT_FOR_DAY)
    const shifts = row.rec.availableShifts || [];
    if (kind !== "raw" && !row.rec.localStatus && row.rec.shiftsKnown && !shiftId) {
      if (shifts.length === 0) { toast.warning(NO_SHIFT_MSG); return; }
      if (shifts.length > 1) { setShiftPick({ iso, row, kind, shifts }); return; }
    }
    setBusy(true);
    try {
      if (!row.rec.localStatus) {
        const res = await fetch(`${API}/api/cutoff-periods/${cutoffId}/approvals/${row.rec.id}`, {
          method: "PATCH", headers: authJson,
          body: JSON.stringify(kind === "raw"
            ? { action: "approve", approvalMode: "raw" }
            : { action: "approve", approvalMode: "schedule", ...(kind === "ot" && { withOT: true }), ...(shiftId && { shiftId }) }),
        });
        if (!res.ok) {
          let j = {}; try { j = await res.json(); } catch { /* non-JSON */ }
          if (j.code === "SHIFT_REQUIRED" && shifts.length > 1) { setShiftPick({ iso, row, kind, shifts }); return; }
          if (j.code === "NO_SHIFT_FOR_DAY") throw new Error(NO_SHIFT_MSG);
          throw new Error(j.message || "Failed to approve");
        }
        setApprovedModes((m) => ({ ...m, [row.rec.id]: kind === "raw" ? "actual" : "schedule" }));
      }
      let otNote = "";
      if (isDaily && (kind === "ot" || kind === "reg")) {
        const block = blockByIso[iso] && blockStatus(blockByIso[iso]) === "pending"
          ? blockByIso[iso]
          : await findDayBlock(empId, iso, kind === "ot" ? 4 : 1); // No OT: one quick look, no waiting
        if (block && block.status === "pending") {
          const res = await fetch(`${API}/api/cutoff-periods/${cutoffId}/ot-blocks/${block.id}`, {
            method: "PATCH", headers: authJson,
            body: JSON.stringify({ action: kind === "ot" ? "approve" : "exclude" }),
          });
          if (!res.ok) toast.error("Approved, but the OT decision didn't save. Decide the OT again on this day.");
          else otNote = kind === "ot" ? ` with ${fmtH(otHoursOf(block))} OT` : ", no OT";
        } else if (kind === "ot") {
          otNote = " · no OT on this day";
        }
      } else if (kind === "raw") {
        otNote = " on Raw";
      }
      await refreshApprovals(row.rec.id);
      refreshOTBlocks();
      facePhotos?.reload?.(); // BB-141: approved punches hide their photos
      setLastAction({ text: `Approved ${fmtIsoDay(iso)}${otNote}`, recId: row.rec.id });
      advanceFrom(iso);
    } catch (err) {
      toast.error(err?.message || "Failed to approve");
    } finally {
      setBusy(false);
    }
  };

  /** OT decision on an already approved day (Daily) */
  const decideBlock = async (iso, block, action) => {
    if (PAUSED || busy) return;
    await doOTBlock(block.id, action);
    setLastAction({ text: `${action === "approve" ? "OT approved" : "No OT"} · ${fmtIsoDay(iso)}`, recId: null });
    advanceFrom(iso);
  };

  const resetDay = (row) => {
    if (PAUSED) return;
    setLastAction(null);
    doReset(row.rec.id);
  };
  const undoLast = () => {
    if (PAUSED || !lastAction?.recId) return;
    doReset(lastAction.recId);
    setLastAction(null);
  };

  /** "Approve N clean days": sequential PATCHes (Schedule, like "Approve"), then ONE /approvals reload */
  const approveClean = async () => {
    if (PAUSED || bulkBusy || !cleanIsos.length) return;
    setBulkBusy(true);
    let ok = 0, failed = 0;
    for (const iso of cleanIsos) {
      const row = simpleRowOf(dayModels[iso]);
      try {
        const res = await fetch(`${API}/api/cutoff-periods/${cutoffId}/approvals/${row.rec.id}`, {
          method: "PATCH", headers: authJson,
          body: JSON.stringify({ action: "approve", approvalMode: "schedule" }),
        });
        if (!res.ok) throw new Error();
        ok++;
      } catch { failed++; }
    }
    await refreshApprovals();
    refreshOTBlocks();
    facePhotos?.reload?.(); // BB-141: approved punches hide their photos
    setBulkBusy(false);
    if (failed === 0) toast.success(`${ok} clean day${ok === 1 ? "" : "s"} approved`);
    else toast.warning(`${ok} approved, ${failed} failed`);
    setLastAction(null);
    setSelectedDay(reviewIsos.find((x) => !cleanIsos.includes(x)) || selectedDay);
  };

  // Detailed rows (phase-1 fallback for Driver/Aide, B&C, leave, conflicts, several punches…)
  const approveOne = (row) => {
    if (PAUSED) return;
    const pick = row.matches ? (row.options.includes("schedule") || row.rec.actions?.includes("approve-schedule") ? "schedule" : "actual") : dayModel.effPick(row);
    if (pick === "hold") return;
    clearPick(row.rec.id);
    setApprovedModes((m) => ({ ...m, [row.rec.id]: row.matches ? "actual" : pick }));
    if (pick === "schedule") handleApproveSchedule(row.rec);
    else requestApproveRaw(row.rec.id);
  };

  const approveRemaining = async () => {
    if (PAUSED || !dayModel) return;
    const todo = [], skipped = [];
    dayModel.pending.forEach((rw) => {
      const pick = rw.matches
        ? (rw.rec.actions?.includes("approve-schedule") && rw.bulkSchedule ? "schedule" : "actual")
        : dayModel.effPick(rw);
      if (pick === "hold" || !pick) { skipped.push(rw); return; }
      if (pick === "schedule" && !rw.bulkSchedule) { skipped.push(rw); return; }
      if (pick === "actual" && rw.rec.noSchedule) { skipped.push(rw); return; }
      todo.push({ rw, mode: pick === "schedule" ? "schedule" : "raw" });
    });
    if (!todo.length) { toast.info("Nothing to approve with the current picks"); return; }
    setBulkBusy(true);
    let ok = 0, failed = 0;
    for (const { rw, mode } of todo) {
      try {
        const res = await fetch(`${API}/api/cutoff-periods/${cutoffId}/approvals/${rw.rec.id}`, {
          method: "PATCH", headers: authJson,
          body: JSON.stringify({ action: "approve", approvalMode: mode }),
        });
        if (!res.ok) throw new Error();
        ok++;
      } catch { failed++; }
    }
    setApprovedModes((m) => {
      const n = { ...m };
      todo.forEach(({ rw, mode }) => { n[rw.rec.id] = rw.matches ? "actual" : mode === "schedule" ? "schedule" : "actual"; });
      return n;
    });
    await refreshApprovals(todo[0].rw.rec.id);
    refreshOTBlocks();
    facePhotos?.reload?.(); // BB-141: approved punches hide their photos
    setPicks((p) => { const n = { ...p }; todo.forEach(({ rw }) => delete n[rw.rec.id]); return n; });
    setBulkBusy(false);
    const held = skipped.length ? ` · ${skipped.length} left for you to decide` : "";
    if (failed === 0) toast.success(`${ok} approved${held}`);
    else toast.warning(`${ok} approved, ${failed} failed${held}`);
  };

  const remainingPay = dayModel
    ? dayModel.pending.reduce((s, rw) => s + (dayModel.effPick(rw) === "hold" ? 0 : dayModel.payOf(rw)), 0)
    : 0;

  // ── Exclude (Calendar page's own dialog; the shared one is skipped) ─────
  const EXCLUDE_CHOICES = [
    { id: "early_regular", value: "Early clock-in for Regular — not a Driver AM run", label: "Early clock-in for Regular, not a Driver AM run",
      desc: (row) => `The punch starts the Regular shift. Driver AM pays 0h; Regular still starts at ${fmtTime(row?.earlyRegular?.regularStart, tz)}.` },
    { id: "invalid",     value: "Suspected invalid punch",             label: "Suspected invalid punch",                 desc: () => "Device, location or time looks wrong." },
    { id: "leave",       value: "Leave takes precedence",              label: "Leave takes precedence",                  desc: () => "Approved leave covers this time." },
    { id: "other",       value: "Other",                               label: "Other",                                   desc: () => "Explain in the note (required)." },
  ];
  const [exTarget, setExTarget] = useState(null);   // { row, suggested, iso }
  const [exChoice, setExChoice] = useState("");
  const [exNote, setExNote]     = useState("");
  const [exBusy, setExBusy]     = useState(false);

  const openExclude = (row, suggested = null) => {
    if (PAUSED) return;
    setExTarget({ row, suggested, iso: selectedDay });
    setExChoice(suggested || "");
    setExNote("");
  };

  const submitExclude = async () => {
    if (PAUSED) return;
    const choice = EXCLUDE_CHOICES.find((c) => c.id === exChoice);
    if (!exTarget || !choice) return;
    const note = exNote.trim();
    if (choice.id === "other" && !note) return;
    setExBusy(true);
    try {
      const res = await fetch(`${API}/api/cutoff-periods/${cutoffId}/approvals/${exTarget.row.rec.id}`, {
        method: "PATCH", headers: authJson,
        body: JSON.stringify({ action: "exclude", reason: choice.value, notes: note || undefined }),
      });
      if (!res.ok) throw new Error();
      const iso = exTarget.iso;
      setExTarget(null);
      await refreshApprovals(exTarget.row.rec.id);
      refreshOTBlocks();
      facePhotos?.reload?.(); // BB-141: approved punches hide their photos
      setLastAction({ text: `Excluded ${iso ? fmtIsoDay(iso) : exTarget.row.label}`, recId: exTarget.row.rec.id });
      if (iso && simpleRowOf(dayModels[iso])) advanceFrom(iso);
    } catch {
      toast.error("Failed to exclude");
    } finally {
      setExBusy(false);
    }
  };

  // ── Keyboard: A approve · R no OT · E exclude · U undo/reset · ← → days ──
  const keyRef = useRef(null);
  keyRef.current = { selectedDay, dayModel, blockByIso, exTarget, busy, isOpenPeriod, lastAction };
  useEffect(() => {
    const onKey = (e) => {
      const k = keyRef.current;
      if (!k || k.exTarget || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (document.querySelector("[role='dialog']")) return;
      const key = e.key.toLowerCase();
      if (key === "arrowright") { e.preventDefault(); moveDay(1); return; }
      if (key === "arrowleft")  { e.preventDefault(); moveDay(-1); return; }
      if (!k.selectedDay || !k.isOpenPeriod || k.busy || PAUSED) return;
      const row = simpleRowOf(k.dayModel);
      if (!row) return;
      const block = k.blockByIso[k.selectedDay];
      const st = row.rec.localStatus;
      if (key === "a" && !st) decideDay(k.selectedDay, row, (isDaily && withOtHoursOf(k.dayModel) > dailyThr + 0.005) ? "ot" : "approve");
      else if (key === "a" && st && block && blockStatus(block) === "pending") decideBlock(k.selectedDay, block, "approve");
      else if (key === "r" && !st && isDaily) decideDay(k.selectedDay, row, "reg");
      else if (key === "r" && st && block && blockStatus(block) === "pending") decideBlock(k.selectedDay, block, "exclude");
      else if (key === "e" && !st && row.rec.actions?.includes("exclude")) openExclude(row);
      else if (key === "u") { if (k.lastAction?.recId) undoLast(); else if (st) resetDay(row); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // re-bound every render so the handlers see current state

  // ─────────────────────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────────────────────
  if (isLoading) {
    return (
      <div className="p-6 space-y-4">
        <Skeleton className="h-14 w-full" />
        <div className="grid lg:grid-cols-[1fr_340px] gap-4">
          <Skeleton className="h-96 w-full rounded-xl" />
          <Skeleton className="h-96 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  const day = selectedDay ? days[selectedDay] : null;

  /** OT chip for a day cell / list row (Daily basis, server blocks only) */
  const otChipFor = (iso, m) => {
    if (isCutoffBasis) return null;
    const b = blockByIso[iso];
    if (b) {
      const st = blockStatus(b), h = fmtH(otHoursOf(b));
      if (st === "approved") return { text: `+${h} OT paid`, cls: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300" };
      if (st === "excluded") return { text: `${h} OT · no OT`, cls: "bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400" };
      return { text: `+${h} OT?`, cls: "bg-orange-700 text-white dark:bg-orange-600" };
    }
    if (isDaily && m && m.pending.length > 0 && withOtHoursOf(m) > dailyThr + 0.005) {
      return { text: `Over ${dailyThr}h`, cls: "border border-orange-300 text-orange-800 dark:border-orange-800 dark:text-orange-300" };
    }
    return null;
  };

  // ── BB-141 face photos (proof of the punch; company setting, required at clock-out and optionally clock-in) ──
  const photoItem = (timeLogId) => (timeLogId && facePhotos?.items?.get(timeLogId)) || null;
  const dayHasPhoto = (d) => d?.leafs?.some((l) => { const it = photoItem(l.timeLogId); return it && (it.in || it.out); });
  const PHOTO_BLOCKED = { approved: "Hidden after approval", expired: "Deleted after 90 days" };
  const renderFaceStrip = (timeLogId) => {
    const it = photoItem(timeLogId);
    if (!it || (!it.in && !it.out)) return null;
    return (
      <div className="space-y-1.5">
        <p className="text-xs text-neutral-500">Face photos</p>
        <div className="flex items-start gap-2 flex-wrap">
          {["in", "out"].map((kind) => (it[kind] ? (
            <FaceThumb
              key={kind}
              photo={it[kind]}
              label={kind === "in" ? "Clock-in" : "Clock-out"}
              token={token}
              onOpen={() => facePhotos.open(it[kind])}
              blockedText={it[kind].unavailable ? PHOTO_BLOCKED[it[kind].unavailable] || "Not available" : null}
            />
          ) : null))}
        </div>
      </div>
    );
  };

  // ── Day panel content (simple 8-hour day) ────────────────────────────────
  /** paid: { inIso, outIso } on an approved day — the second bar shows what was paid, not the real punch */
  const renderTimeline = (row, block, paid) => {
    const st = row.staff;
    const S = new Date(st.startIso).getTime(), E = new Date(st.endIso).getTime();
    const I = new Date(paid?.inIso || st.rawIn).getTime();
    const outIso = paid ? paid.outIso : st.rawOut;
    const O = outIso ? new Date(outIso).getTime() : null;
    const H = 3600000;
    const lo = Math.floor((Math.min(S, I) - H) / H) * H;
    const hi = Math.ceil((Math.max(E, O ?? E) + H) / H) * H;
    const pct = (t) => `${((Math.max(lo, Math.min(hi, t)) - lo) / (hi - lo)) * 100}%`;
    const w = (a, b) => `${(Math.max(0, Math.min(hi, b) - Math.max(lo, a)) / (hi - lo)) * 100}%`;
    const otH = block ? otHoursOf(block) : 0;
    const otStart = O != null && otH > 0 ? O - otH * H : null;
    const ticks = Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * i) / 4);
    return (
      <div className="grid grid-cols-[64px_1fr] gap-x-2 gap-y-1.5 items-center text-[11px] text-neutral-500">
        <span>Scheduled</span>
        <div className="relative h-3.5 rounded bg-neutral-100 dark:bg-neutral-800">
          {/* positions computed from the shift and punch times */}
          <span className="absolute inset-y-0 rounded bg-neutral-300 dark:bg-neutral-600" style={{ left: pct(S), width: w(S, E) }} />
        </div>
        <span>{paid ? "Paid" : "Clocked"}</span>
        <div className="relative h-3.5 rounded bg-neutral-100 dark:bg-neutral-800">
          {O != null ? (
            <>
              <span className={`absolute inset-y-0 ${paid ? "bg-green-500 dark:bg-green-600" : "bg-orange-400 dark:bg-orange-500"} ${otStart ? "rounded-l" : "rounded"}`} style={{ left: pct(I), width: w(I, otStart ?? O) }} />
              {otStart && <span className={`absolute inset-y-0 rounded-r ${paid ? "bg-green-700 dark:bg-green-500" : "bg-orange-700 dark:bg-orange-600"}`} style={{ left: pct(otStart), width: w(otStart, O) }} />}
            </>
          ) : (
            <span className="absolute inset-y-0 rounded-l bg-gradient-to-r from-orange-400 to-transparent" style={{ left: pct(I), width: w(I, Math.min(hi, I + 2 * H)) }} />
          )}
        </div>
        <span />
        <div className="flex justify-between text-[10px] text-neutral-400">
          {ticks.map((t) => <span key={t}>{new Date(t).toLocaleTimeString("en-US", { hour: "numeric", hour12: true, timeZone: tz })}</span>)}
        </div>
      </div>
    );
  };

  const renderSimpleDay = (iso, m, row, compact) => {
    const st = row.staff;
    const status = row.rec.localStatus;
    const block = blockByIso[iso];
    const bst = block ? blockStatus(block) : null;
    // Previews = what each approval would store, unpaid lunch already off (server's own lunch figure)
    const noOtH  = st.schedH ?? 0;               // No OT  / Approve = Approve Schedule
    const withH  = st.otH ?? noOtH;              // With OT          = Approve Schedule + withOT
    const rawH   = st.actH ?? 0;                 // Raw              = Approve Raw
    const pay = noOtH;
    // After approval: the stored hours
    const storedH = row.rec.actualHours ?? (Number(row.rec.hours) || 0);
    const paidH = status && status !== "excluded" ? storedH : pay;
    const inN = inNote(st.inState), outN = outNote(st.outState);
    // Approved: paid times come from the approval (approvedClockIn/Out), paid hours from its actualHours
    // (lunch is off, so they aren't end − start). The real punch stays originalTimeIn/Out → timeIn/Out (st.rawIn/rawOut).
    const approvedSpan = status && status !== "excluded" && row.rec.approvedClockIn && row.rec.approvedClockOut
      ? { inIso: row.rec.approvedClockIn, outIso: row.rec.approvedClockOut } : null;
    const spansNextDay = (a, b) => new Date(a).toLocaleDateString("en-CA", { timeZone: tz }) !== new Date(b).toLocaleDateString("en-CA", { timeZone: tz });
    const nextDay = st.rawOut && new Date(st.rawOut).toLocaleDateString("en-CA", { timeZone: tz }) !== new Date(st.rawIn).toLocaleDateString("en-CA", { timeZone: tz });
    const overThr = isDaily && withH > dailyThr + 0.005;   // With OT would go past 8h → an OT block
    const otPrev  = overThr ? withH - dailyThr : 0;
    const canExclude = row.rec.actions?.includes("exclude");
    const noOut = st.outState.kind === "noOut";
    const btn = "h-10 px-3.5 rounded-lg text-sm font-semibold whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed";
    const primary = `${btn} bg-orange-700 hover:bg-orange-800 text-white dark:bg-orange-600 dark:hover:bg-orange-700`;
    const secondary = `${btn} border border-neutral-300 bg-white hover:bg-neutral-50 text-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800`;
    const danger = `${btn} border border-red-200 bg-white text-red-700 hover:bg-red-50 dark:border-red-900 dark:bg-neutral-900 dark:text-red-400`;
    const dis = PAUSED || busy || !isOpenPeriod;
    const tip = PAUSED ? PAUSE_TIP : "";
    // No shift that day (server sent an empty list): Scheduled is refused; Raw / Edit / Exclude still work
    const noShift = !!row.rec.shiftsKnown && (row.rec.availableShifts || []).length === 0;
    const disS = dis || noShift;

    const facts = (
      <div className="space-y-3 min-w-0">
        {renderTimeline(row, block && bst !== "excluded" ? block : null, approvedSpan)}
        {approvedSpan ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-neutral-500">Paid</dt>
            <dd className="text-right">
              <strong>{fmtTime(approvedSpan.inIso, tz)} – {fmtTime(approvedSpan.outIso, tz)}{spansNextDay(approvedSpan.inIso, approvedSpan.outIso) ? " (next day)" : ""}</strong>
              {st.shiftTz && <span className="block text-[11px] text-neutral-400">{fmtTime(approvedSpan.inIso, st.shiftTz)} – {fmtTime(approvedSpan.outIso, st.shiftTz)} {zoneCity(st.shiftTz)} time</span>}
            </dd>
            <dt className="text-neutral-400 text-xs pt-0.5">Clocked</dt>
            <dd className="text-right text-xs text-neutral-400 pt-0.5">
              {fmtTime(st.rawIn, tz)} – {st.rawOut ? fmtTime(st.rawOut, tz) : "no clock-out"} · {fmtH(m.clocked)}
            </dd>
          </dl>
        ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-neutral-500">Clock in</dt>
          <dd className="text-right">
            <strong>{fmtTime(st.rawIn, tz)}</strong> <span className={`text-xs ${inN.tone}`}>· {inN.text}</span>
            {st.shiftTz && <span className="block text-[11px] text-neutral-400">{fmtTime(st.rawIn, st.shiftTz)} {zoneCity(st.shiftTz)}</span>}
          </dd>
          <dt className="text-neutral-500">Clock out</dt>
          <dd className="text-right">
            {noOut ? <span className="text-xs text-red-600 dark:text-red-400 font-semibold">no clock-out</span> : (
              <>
                <strong className={st.outState.kind === "past" ? "text-orange-700 dark:text-orange-400" : ""}>{fmtTime(st.rawOut, tz)}{nextDay ? " (next day)" : ""}</strong> <span className={`text-xs ${outN.tone}`}>· {outN.text}</span>
                {st.shiftTz && <span className="block text-[11px] text-neutral-400">{fmtTime(st.rawOut, st.shiftTz)} {zoneCity(st.shiftTz)}</span>}
              </>
            )}
          </dd>
          <dt className="text-neutral-500">Clocked</dt>
          <dd className="text-right font-bold">{fmtH(m.clocked)}</dd>
        </dl>
        )}
        {renderFaceStrip(row.rec.timeLogId)}
        {st.outside && (
          <p className="text-xs text-neutral-500">The punch is outside the {fmtTime(st.startIso, tz)} – {fmtTime(st.endIso, tz)} shift.</p>
        )}
        <div className={`rounded-lg px-3 py-2.5 text-sm space-y-1 ${
          status && status !== "excluded" ? "bg-green-50 dark:bg-green-950/20" : status === "excluded" ? "bg-neutral-50 dark:bg-neutral-900/60" : block || overThr ? "bg-orange-50 dark:bg-orange-950/20" : "bg-neutral-50 dark:bg-neutral-900/60"
        }`}>
          {!status && st.lunchMin > 0 && (
            <div className="flex justify-between text-neutral-600 dark:text-neutral-300"><span>Unpaid lunch</span><span>−{fmtDur(st.lunchMin)}</span></div>
          )}
          {!status ? (
            <>
              {overThr && (
                <div className="flex justify-between"><span>With OT</span><strong>{fmtH(withH)} <span className="font-normal text-orange-700 dark:text-orange-400">(+{fmtH(otPrev)} OT)</span></strong></div>
              )}
              <div>
                <div className="flex justify-between"><span>{overThr ? "No OT" : "Scheduled"}</span><strong>{fmtH(noOtH)}</strong></div>
                <p className="text-[11px] text-neutral-500">Full {row.windowText} shift{st.lunchMin > 0 ? `, −${fmtDur(st.lunchMin)} lunch` : ""}</p>
              </div>
              <div className="text-neutral-500">
                <div className="flex justify-between"><span>Raw</span><span>{fmtH(rawH)}{isDaily && rawH > dailyThr + 0.005 ? ` (+${fmtH(rawH - dailyThr)} OT)` : ""}</span></div>
                {st.actOutIso && (
                  <p className="text-[11px]">
                    {fmtTime(st.actInIso, tz)} → {fmtTime(st.actOutIso, tz)}
                    {st.outState.kind === "leftEarly" ? (st.earlyOutSnapped ? ` (left ${fmtDur(st.outState.mins)} early, within the ${earlyClockOutGraceMinutes ?? 20}-min grace)` : ` (left ${fmtDur(st.outState.mins)} early, beyond the ${earlyClockOutGraceMinutes ?? 20}-min grace)`) : ""}
                    {st.lunchMin > 0 ? `, −${fmtDur(st.lunchMin)} lunch` : ""}
                  </p>
                )}
              </div>
            </>
          ) : (
            <div className="flex justify-between"><span>Regular</span><strong>{status === "excluded" ? "0h" : fmtH(paidH)}</strong></div>
          )}
          {status && block ? (
            <div className="flex justify-between">
              <span>Overtime <span className="text-neutral-500">· past {dailyThr}h in the day</span></span>
              <strong className={bst === "approved" ? "text-green-700 dark:text-green-400" : bst === "excluded" ? "text-neutral-400 line-through" : "text-orange-700 dark:text-orange-400"}>
                {fmtH(otHoursOf(block))}
              </strong>
            </div>
          ) : null}
          <div className="flex justify-between pt-1 border-t border-dashed border-neutral-200 dark:border-neutral-700">
            <span className="font-semibold">Paying</span>
            <strong className="text-base">
              {status === "excluded" ? "0h"
                : !status ? (overThr ? `${fmtH(withH)} with OT` : fmtH(noOtH))
                : block && bst === "approved" ? `${fmtH(paidH)} · ${fmtH(otHoursOf(block))} OT`
                : block && bst === "pending" ? `${fmtH(paidH)} · ${fmtH(otHoursOf(block))} OT?`
                : fmtH(paidH)}
            </strong>
          </div>
        </div>
      </div>
    );

    let actions;
    if (!isOpenPeriod) {
      actions = <p className="text-sm text-neutral-500">This cutoff is {cutoff?.status}. Nothing can change here.</p>;
    } else if (!status && noOut) {
      actions = (
        <div className="space-y-2">
          <p className="text-xs text-neutral-500">No clock-out. Fix the punch, or pay to the shift end.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={secondary} disabled={dis} title={tip} onClick={() => setShowDetail(true)}>Pay to shift end…</button>
            {canExclude && <button type="button" className={danger} disabled={dis} title={tip} onClick={() => openExclude(row)}>Exclude</button>}
          </div>
        </div>
      );
    } else if (!status) {
      const canRaw = row.rec.actions?.includes("approve-raw") && Math.abs(rawH - (overThr ? withH : noOtH)) > 0.005;
      actions = (
        <div className="space-y-2">
          {noShift && <p className="text-xs text-amber-700 dark:text-amber-400">{NO_SHIFT_MSG}</p>}
          {/* BB-161: the day's OT request + the cap (OT pre-approval rule on) */}
          <OtRequestLine rec={row.rec} />
          <OtRuleNote />
          <div className="flex flex-wrap gap-2">
            {overThr ? (
              <>
                <button type="button" className={`${primary} flex-1`} disabled={disS} title={noShift ? NO_SHIFT_MSG : tip || "Approve Schedule: the full shift plus the time after the shift end"} onClick={() => decideDay(iso, row, "ot")}>
                  Approve with OT · {fmtH(withH)} (+{fmtH(otPrev)} OT)
                </button>
                <button type="button" className={`${secondary} flex-1`} disabled={disS} title={noShift ? NO_SHIFT_MSG : tip || "Approve Schedule: the full shift"} onClick={() => decideDay(iso, row, "reg")}>
                  No OT · {fmtH(noOtH)}
                </button>
              </>
            ) : (
              <button type="button" className={`${primary} flex-1`} disabled={disS} title={noShift ? NO_SHIFT_MSG : tip || "Approve Schedule: the full shift"} onClick={() => decideDay(iso, row, "approve")}>
                Approve · {fmtH(noOtH)}
              </button>
            )}
            {canExclude && <button type="button" className={danger} disabled={dis} title={tip} onClick={() => openExclude(row)}>Exclude</button>}
          </div>
          {canRaw && (
            <button type="button" disabled={dis} title={tip || "Approve Raw: pays from the real clock-in to the real clock-out"} onClick={() => decideDay(iso, row, "raw")}
              className="h-8 px-3 rounded-md border border-neutral-300 bg-white text-xs font-semibold text-neutral-700 hover:border-orange-300 disabled:opacity-40 disabled:cursor-not-allowed dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300">
              Raw · {fmtH(rawH)}{isDaily && rawH > dailyThr + 0.005 ? ` (+${fmtH(rawH - dailyThr)} OT)` : ""}
            </button>
          )}
        </div>
      );
    } else {
      const ml = modeLabel(row.rec);
      const doneText = status === "excluded" ? "✕ Excluded · paying 0h"
        : block && bst === "approved" ? `✓ Approved${ml ? ` · ${ml}` : ""} · ${fmtH(paidH)} + ${fmtH(otHoursOf(block))} OT`
        : block && bst === "excluded" ? `✓ Approved${ml ? ` · ${ml}` : ""}, no OT · ${fmtH(paidH)}`
        : `✓ Approved${ml ? ` · ${ml}` : ""} · ${fmtH(paidH)}`;
      const next = nextReviewAfter(iso);
      actions = (
        <div className="space-y-2">
          {block && bst === "pending" && status !== "excluded" && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={`${primary} flex-1`} disabled={dis} title={tip} onClick={() => decideBlock(iso, block, "approve")}>Approve OT · {fmtH(otHoursOf(block))}</button>
              <button type="button" className={`${secondary} flex-1`} disabled={dis} title={tip} onClick={() => decideBlock(iso, block, "exclude")}>No OT</button>
            </div>
          )}
          <div className={`flex items-center h-10 px-3 rounded-lg text-sm font-semibold ${
            status === "excluded" ? "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300" : "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300"
          }`}>{doneText}</div>
          {/* Reset + Next always share one row, half and half */}
          <div className="flex gap-2">
            <button type="button" className={`${secondary} flex-1 min-w-0 px-2`} disabled={dis || row.rec.isApproving} title={tip || "Back to pending"} onClick={() => resetDay(row)}>Reset</button>
            {next && <button type="button" className={`${primary} flex-1 min-w-0 px-2`} title={`Next day to review: ${fmtIsoDay(next)}`} onClick={() => { setShowDetail(false); setSelectedDay(next); }}>Next ›</button>}
          </div>
        </div>
      );
    }

    return (
      <div className={compact ? "space-y-3" : "grid md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-5"}>
        {facts}
        <div className="flex flex-col justify-end gap-2 min-w-0">
          {actions}
          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              aria-expanded={showDetail}
              onClick={() => setShowDetail((v) => !v)}
              className="inline-flex items-center gap-1 rounded text-xs font-medium text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-300"
            >
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showDetail ? "rotate-180" : ""}`} />
              {showDetail ? "Hide details" : "Details"}
            </button>
            {!PAUSED && isOpenPeriod && <ShortcutsHint isDaily={isDaily} />}
          </div>
        </div>
      </div>
    );
  };

  // ── Detailed rows as stacked cards (side panel: too narrow for the 5-column table) ──
  const renderDetailCards = () => (
    <div className="border-t border-neutral-200 dark:border-neutral-800 divide-y divide-neutral-100 dark:divide-neutral-800">
      {dayModel.rows.length === 0 ? (
        <p className="px-3 py-6 text-center text-sm text-neutral-500">No punches on this day.</p>
      ) : dayModel.rows.map((row) => {
        const rec = row.rec;
        if (row.kind === "leave") {
          return (
            <div key={row.key} className="px-3 py-3 bg-blue-50/40 dark:bg-blue-950/10 space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-sm font-semibold">{rec.leaveInfo?.type || "Leave"}</p>
                <p className="text-sm"><strong>{fmtH(rec.payableHours ?? rec.hours)}</strong> <span className="text-xs text-neutral-500">pre-approved</span></p>
              </div>
              {rec.leaveInfo ? (() => {
                const L = rec.leaveInfo;
                const range = L.startDate && L.endDate
                  ? (L.startDate === L.endDate ? fmtIsoDay(L.startDate) : `${fmtIsoDay(L.startDate)} – ${fmtIsoDay(L.endDate)}`)
                  : null;
                const payNote = rec.tags?.[0]?.label === "Partially Paid" && rec.hours
                  ? `Partially paid: ${fmtH(rec.payableHours)} of ${fmtH(rec.hours)} this day`
                  : rec.tags?.[0]?.label === "Unpaid" ? "Unpaid this day" : "Paid";
                return (
                  <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-2 gap-y-1 text-xs">
                    {range && (<><dt className="text-neutral-500">Request</dt><dd className="text-neutral-800 dark:text-neutral-200">{range}</dd></>)}
                    <dt className="text-neutral-500">Status</dt>
                    <dd className="text-neutral-800 dark:text-neutral-200 capitalize">{L.status || "approved"}{L.status === "approved" || !L.status ? ` · ${payNote}` : ""}</dd>
                    {(L.paidHours != null || L.unpaidHours != null) && (
                      <><dt className="text-neutral-500">Whole request</dt><dd className="text-neutral-800 dark:text-neutral-200">{fmtH(L.paidHours || 0)} paid{L.unpaidHours ? ` · ${fmtH(L.unpaidHours)} unpaid` : ""}</dd></>
                    )}
                    {L.reason && (<><dt className="text-neutral-500">Reason</dt><dd className="text-neutral-800 dark:text-neutral-200 break-words">{L.reason}</dd></>)}
                    {L.approverComments && (<><dt className="text-neutral-500">Approver note</dt><dd className="text-neutral-800 dark:text-neutral-200 break-words">{L.approverComments}</dd></>)}
                  </dl>
                );
              })() : (
                <p className="text-xs text-neutral-600 dark:text-neutral-300">{stripHtml(rec.detail)}{rec.tags?.[0]?.label ? ` · ${rec.tags[0].label}` : ""}</p>
              )}
              {rec.leaveInfo?.id && (
                <a href={`/dashboard/company/leave-requests?leaveId=${encodeURIComponent(rec.leaveInfo.id)}`} className="inline-flex text-xs font-semibold text-orange-700 hover:underline dark:text-orange-400">
                  Open leave request ›
                </a>
              )}
            </div>
          );
        }
        if (row.kind === "unsynced") {
          return (
            <div key={row.key} className="px-3 py-3 space-y-0.5">
              <p className="text-sm font-semibold">Punch <span className="font-normal text-neutral-600 dark:text-neutral-300">{rec.timeIn} → {rec.timeOut}</span></p>
              <p className="text-xs text-amber-700 dark:text-amber-400">Not synced yet — use Sync</p>
            </div>
          );
        }
        if (row.kind === "conflict") {
          return (
            <div key={row.key} className={`px-3 py-3 space-y-2 ${!rec.localStatus ? "bg-red-50/60 dark:bg-red-950/10" : ""}`}>
              <p className="text-sm font-semibold">Punch vs leave</p>
              <p className="text-xs text-neutral-600 dark:text-neutral-300">{stripHtml(rec.detail)}</p>
              {rec.localStatus ? <p className="text-xs text-neutral-500">Resolved</p> : isOpenPeriod ? (
                <div className="grid grid-cols-2 gap-2">
                  <Button size="sm" variant="outline" disabled={PAUSED} title={PAUSED ? PAUSE_TIP : ""} onClick={PAUSED ? undefined : () => doConflict(rec.id, "punch")}>Keep punch</Button>
                  <Button size="sm" variant="outline" disabled={PAUSED} title={PAUSED ? PAUSE_TIP : ""} onClick={PAUSED ? undefined : () => doConflict(rec.id, "leave")}>Keep leave</Button>
                </div>
              ) : null}
            </div>
          );
        }
        const st = rec.localStatus;
        const excluded = st === "excluded";
        const needsDecision = !st && !rec.isFixedHours && !row.matches;
        const pick = dayModel.effPick(row);
        const paidSchedule = st && !row.matches && row.hours.schedule != null ? paidMode(row) === "schedule" : null;
        const statusText = rec.isFixedHours ? "Fixed hours" : excluded ? "Excluded" : st ? "Approved" : needsDecision ? "Needs a decision" : "Pending";
        const statusTone = needsDecision ? "text-orange-700 dark:text-orange-400" : st === "approved" || st === "resolved" ? "text-green-700 dark:text-green-400" : "text-neutral-500";
        return (
          <div key={row.key} className={`px-3 py-3 space-y-2 ${excluded ? "bg-neutral-50 dark:bg-neutral-900/60" : needsDecision ? "bg-orange-50/50 dark:bg-orange-950/10" : ""}`}>
            <div className="flex items-baseline justify-between gap-2">
              <p className={`text-sm font-semibold ${excluded ? EXCLUDED_TEXT : "text-neutral-900 dark:text-neutral-100"}`}>{row.label}</p>
              <p className={`text-[11px] font-semibold ${statusTone}`}>{statusText}</p>
            </div>
            <dl className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-2 gap-y-1 text-xs">
              <dt className="text-neutral-500">Window</dt>
              <dd className={excluded ? EXCLUDED_TEXT : "text-neutral-800 dark:text-neutral-200"}>{row.windowText}</dd>
              <dt className="text-neutral-500">Punches</dt>
              <dd className={excluded ? EXCLUDED_TEXT : "text-neutral-800 dark:text-neutral-200"}>
                {row.kind === "segment" && row.missed ? <span className="text-neutral-400">nothing on the clock</span>
                  : row.kind === "segment" ? (
                    <>
                      <ClockInText state={row.inState} text={fmtTime(row.actIn, tz)} muted={excluded} fallbackBold />
                      {" – "}
                      {row.outState?.kind === "noOut" ? <span className="text-red-600 dark:text-red-400 font-semibold">no clock-out</span>
                        : row.outState?.kind === "past" && !excluded ? <strong className="text-orange-700 dark:text-orange-400" title="Past the window: possible OT">{fmtTime(row.actOut, tz)}</strong>
                        : fmtTime(row.actOut, tz)}
                    </>
                  ) : (
                    <>
                      <ClockInText state={row.inState} text={row.actInText} muted={excluded} fallbackBold />
                      {" → "}
                      {!excluded && row.outState?.kind === "noOut"
                        ? <strong className="text-red-600 dark:text-red-400">{row.actOutText}</strong>
                        : !excluded && row.outState?.kind === "past"
                        ? <strong className="text-orange-700 dark:text-orange-400" title="Past the shift end: possible OT">{row.actOutText}</strong>
                        : row.actOutText}
                    </>
                  )}
              </dd>
            </dl>
            {!excluded && (row.chips.length > 0 || row.lunchMin > 0 || rec.timeLogId) && (
              <div className="flex flex-wrap items-center gap-1">
                {row.chips.map((c, ci) => <Chip key={ci} kind={c.kind}>{c.label}</Chip>)}
                {row.lunchMin > 0 && <Chip kind="neutral">Lunch {fmtDur(row.lunchMin)}</Chip>}
                {rec.timeLogId && <FacePhotoIcons timeLogId={rec.timeLogId} />}
              </div>
            )}
            {rec.isApproving ? <p className="text-xs text-neutral-500">Saving…</p>
              : rec.isFixedHours ? <p className="text-xs text-neutral-500">Not paid · covered by fixed hours</p>
              : excluded ? null
              : row.matches || (st && paidSchedule == null) ? (
                <p className="text-xs"><strong className="text-sm">{fmtH(st ? (rec.actualHours ?? rec.hours) : (row.hours.schedule ?? row.hours.actual))}</strong> <span className="text-neutral-500">· {row.matches ? row.matchText : "approved"}</span></p>
              ) : (
                <div className="space-y-1">
                  <div className="flex flex-wrap rounded-lg bg-neutral-100 dark:bg-neutral-800 p-0.5 gap-0.5">
                    {(st ? ["schedule", "actual"].filter((o) => row.hours[o] != null) : row.options).map((o) => (
                      <PayOption
                        key={o}
                        label={o === "schedule" ? row.scheduleLabel : OPTION_LABEL[o]}
                        hours={o === "schedule" && row.hours.schedule == null ? null : row.hours[o]}
                        selected={st ? (o === "schedule") === paidSchedule : pick === o}
                        disabled={!!st || !isOpenPeriod}
                        onSelect={() => choose(rec.id, o)}
                      />
                    ))}
                  </div>
                  {!st && row.helper[pick] && <p className="text-[11px] text-neutral-500">{row.helper[pick]}</p>}
                </div>
              )}
            {!rec.isApproving && !rec.isFixedHours && isOpenPeriod && (
              st ? (
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-semibold ${excluded ? "text-neutral-500" : "text-green-700 dark:text-green-400"}`}>{excluded ? "Excluded" : `✓ Approved${modeLabel(rec) ? ` · ${modeLabel(rec)}` : ""}`}</span>
                  <TextLink disabled={PAUSED} title={PAUSED ? PAUSE_TIP : ""} onClick={() => doReset(rec.id)}>Reset to pending</TextLink>
                </div>
              ) : (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={PAUSED ? undefined : () => approveOne(row)}
                    disabled={PAUSED || (!row.matches && pick === "hold")}
                    title={PAUSED ? PAUSE_TIP : !row.matches && pick === "hold" ? "Fix the punch first, or choose Schedule" : ""}
                    className="flex-1 h-8 rounded-md border border-green-300 bg-white text-xs font-semibold text-green-700 hover:bg-green-50 disabled:opacity-40 disabled:cursor-not-allowed dark:border-green-800 dark:bg-neutral-900 dark:text-green-400"
                  >
                    ✓ Approve
                  </button>
                  {rec.actions?.includes("exclude") && (
                    <button
                      type="button"
                      onClick={PAUSED ? undefined : () => openExclude(row, row.earlyRegular ? "early_regular" : null)}
                      disabled={PAUSED}
                      title={PAUSED ? PAUSE_TIP : "Exclude"}
                      className="h-8 px-3 rounded-md border border-red-200 bg-white text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed dark:border-red-900 dark:bg-neutral-900 dark:text-red-400"
                    >
                      Exclude
                    </button>
                  )}
                </div>
              )
            )}
          </div>
        );
      })}
    </div>
  );

  // ── Detailed rows (phase-1 fallback; also "Details" on a simple day) ─────
  const renderDetail = (compact) => ( // compact: side panel (narrower footer)
    <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 overflow-hidden">
      {(dayModel.banners.length > 0 || dayModel.lunchLines.length > 0) && (
        <div className="px-3 py-2.5 space-y-1.5">
          {dayModel.lunchLines.map((l) => (
            <p key={`lunch-${l.key}`} className="text-xs text-neutral-500 flex items-center gap-2 flex-wrap">
              <Chip kind="neutral">{l.chip}</Chip>
              <span>{l.text} · {l.where}</span>
            </p>
          ))}
          {dayModel.banners.map((b, bi) => {
            const target = b.rowId ? dayModel.rows.find((x) => x.rec.id === b.rowId) : null;
            const st = target?.rec.localStatus;
            if (st) {
              const how = st === "excluded" ? "excluded" : `paid${modeLabel(target.rec) ? ` on ${modeLabel(target.rec)}` : ""} · ${fmtH(target.rec.actualHours ?? target.rec.hours)}`;
              return (
                <p key={bi} className="text-xs text-neutral-500 flex items-center gap-2 flex-wrap">
                  <span className="text-green-700 dark:text-green-400">✓</span>
                  <span>{[b.chip, String(b.strong || "").replace(/[.,]$/, "")].filter((t, ti, arr) => t && arr.indexOf(t) === ti).join(" · ")}</span>
                  <span className="text-neutral-400">· resolved, {how}</span>
                </p>
              );
            }
            return (
              <div key={bi} className="flex items-start gap-2 text-xs text-neutral-600 dark:text-neutral-300">
                {b.chip && <span className="flex-shrink-0 mt-px"><Chip kind={b.kind}>{b.chip}</Chip></span>}
                <span className="flex-1 min-w-0 leading-snug"><span className="font-semibold text-neutral-800 dark:text-neutral-100">{b.strong}</span>{b.text}</span>
                {b.action && isOpenPeriod && (() => {
                  const tgt = dayModel.rows.find((x) => x.rec.id === b.action.recId);
                  return tgt ? (
                    <Button size="sm" variant="outline" className="h-7 text-xs border-red-200 text-red-700 bg-white hover:bg-red-50 dark:bg-neutral-900 dark:border-red-900 dark:text-red-400"
                      disabled={PAUSED} title={PAUSED ? PAUSE_TIP : ""}
                      onClick={PAUSED ? undefined : () => openExclude(tgt, b.action.reason)}>
                      {b.action.label}
                    </Button>
                  ) : null;
                })()}
              </div>
            );
          })}
        </div>
      )}
      {renderDetailCards()}
      {isOpenPeriod && dayModel.pending.length > 0 && (
        <div className={`flex gap-3 px-3 py-2.5 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/50 ${compact ? "flex-col items-stretch" : "items-center justify-between flex-wrap"}`}>
          <p className="text-xs text-neutral-500">Pick how to pay each flagged row, then approve. Undecided rows stay pending.</p>
          <Button size="sm" onClick={PAUSED ? undefined : approveRemaining} disabled={PAUSED || bulkBusy} title={PAUSED ? PAUSE_TIP : ""} className="bg-orange-700 hover:bg-orange-800 text-white gap-1.5 dark:bg-orange-600">
            {bulkBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Approve remaining · pay {fmtH(remainingPay)}
          </Button>
        </div>
      )}
    </div>
  );

  /** The selected day, wherever it's shown (side panel, under its week, under its list row) */
  const renderDayPanel = (placement) => {
    if (!selectedDay || !day || !dayModel) {
      return <p className="text-sm text-neutral-500">Pick a day on the calendar.</p>;
    }
    const compact = placement === "side";
    const row = simpleRowOf(dayModel);
    const pill = STATUS_PILL[day.status] || STATUS_PILL.off;
    const shiftText = row ? `Scheduled ${row.label} · ${row.windowText}` : dayModel.driver ? `Driver day · ${dayModel.driver.segments} segments` : DAY_NOTE[day.status] || "";
    return (
      <div className="space-y-3">
        <div className="flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100">{fmtIsoDay(selectedDay)}</h3>
              <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${pill.cls}`}>{pill.label}</span>
              {/* Driver/Aide: the day's real punch, clock-in → clock-out, beside the status */}
              {dayModel.driver?.a?.rawIn && (
                <span className="text-sm font-semibold text-orange-700 dark:text-orange-400 whitespace-nowrap" title="Actual clock-in → clock-out">
                  {fmtTime(dayModel.driver.a.rawIn, tz)} – {dayModel.driver.a.rawOut ? fmtTime(dayModel.driver.a.rawOut, tz) : "no clock-out"}
                </span>
              )}
              {dayModel.weekend && <Chip kind="neutral">Weekend</Chip>}
              {day.training && <Chip kind="grace">Training</Chip>}
            </div>
            {row ? (
              <div className="mt-0.5 leading-snug">
                <p className="text-xs text-neutral-500">Scheduled {row.label}</p>
                <p className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">{row.windowText}</p>
                {/* The shift was entered in another zone: show it as entered (the page itself is in the company zone) */}
                {row.staff?.shiftTz && (
                  <p className="text-[11px] text-neutral-400" title={`This shift was set up in ${zoneCity(row.staff.shiftTz)} time. Times on this page are in the company's time zone.`}>
                    {fmtTime(row.staff.startIso, row.staff.shiftTz)} – {fmtTime(row.staff.endIso, row.staff.shiftTz)} {zoneCity(row.staff.shiftTz)} time
                  </p>
                )}
              </div>
            ) : (
              <p className="text-xs text-neutral-500 mt-0.5">{shiftText}</p>
            )}
          </div>
          <div className="flex gap-1">
            <Button variant="outline" size="icon" className="h-8 w-8" aria-label="Previous day" onClick={() => moveDay(-1)}><ChevronLeft className="w-4 h-4" /></Button>
            <Button variant="outline" size="icon" className="h-8 w-8" aria-label="Next day" onClick={() => moveDay(1)}><ChevronRight className="w-4 h-4" /></Button>
            {placement !== "side" && (
              <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Close day" onClick={() => setSelectedDay(null)}><X className="w-4 h-4" /></Button>
            )}
          </div>
        </div>
        {lastAction && (
          <div className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-300 rounded-md bg-neutral-50 dark:bg-neutral-800/60 px-2.5 py-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-green-600" />
            <span className="flex-1">{lastAction.text}</span>
            {lastAction.recId && isOpenPeriod && <TextLink disabled={PAUSED} onClick={undoLast}>Undo</TextLink>}
            <button type="button" aria-label="Dismiss" className="text-neutral-400 hover:text-neutral-700" onClick={() => setLastAction(null)}><X className="w-3 h-3" /></button>
          </div>
        )}
        {busy && <p className="text-xs text-neutral-500 inline-flex items-center gap-1.5"><Loader2 className="w-3 h-3 animate-spin" /> Saving…</p>}
        {row ? renderSimpleDay(selectedDay, dayModel, row, compact) : dayModel.rows.length === 0 ? (
          <p className="text-sm text-neutral-500">{day.status === "off" ? (selectedDay > todayIso ? "Upcoming · nothing yet" : "Day off · no punches") : DAY_NOTE[day.status]}</p>
        ) : null}
        {(!row && dayModel.rows.length > 0) || (row && showDetail) ? renderDetail(placement === "side") : null}
        {!row && dayModel.rows.length > 0 && (isBNC || emp?.fixedHours || dayModel.driver) && (
          <p className="text-[11px] text-neutral-500">
            {emp?.fixedHours ? "Fixed hours: punches on scheduled days are covered by the flat hours and aren't paid. Off-day punches can be approved as OT."
              : dayModel.driver ? "Driver/Aide days keep the segment rows for now; the one-click layout comes next."
              : "B&C: Schedule opens the shift picker; the one-click layout comes next."}
          </p>
        )}
      </div>
    );
  };

  const pickDay = (iso) => {
    setShowDetail(false);
    if (openIn === "inline" && selectedDay === iso) { setSelectedDay(null); return; }
    setSelectedDay(iso);
  };

  // ── Calendar grid ────────────────────────────────────────────────────────
  const firstIso = periodDays[0]?.isoDate;
  const lastIso  = periodDays[periodDays.length - 1]?.isoDate;
  const renderCalendar = () => (
    <div className="overflow-x-auto">
      <div className="min-w-[520px] space-y-1">
        <div className="grid grid-cols-[repeat(7,minmax(0,1fr))_4.75rem] gap-1 text-[11px] font-semibold text-neutral-500 px-0.5">
          {WEEKDAYS_SUN.map((w) => <span key={w}>{w}</span>)}
          <span className="text-orange-700 dark:text-orange-300">Week</span>
        </div>
        {weeks.map((week, wi) => {
          const inPeriod = week.filter((iso) => labelByIso[iso]);
          const pay     = inPeriod.reduce((s, iso) => s + (dayModels[iso]?.approvedH || 0), 0);
          const waiting = inPeriod.reduce((s, iso) => s + (dayModels[iso]?.waitingH || 0), 0);
          const otW     = isCutoffBasis ? 0 : inPeriod.reduce((s, iso) => {
            const b = blockByIso[iso];
            return s + (b && blockStatus(b) === "approved" ? otHoursOf(b) : 0);
          }, 0);
          const allAhead = inPeriod.length > 0 && inPeriod.every((iso) => iso > todayIso);
          const expand = openIn === "inline" && view === "calendar" && selectedDay && week.includes(selectedDay);
          return (
            <div key={wi} className="grid grid-cols-[repeat(7,minmax(0,1fr))_4.75rem] gap-1">
              {week.map((iso) => {
                const label = labelByIso[iso];
                if (!label) {
                  return (
                    <div key={iso} className="rounded-md border border-dashed border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/40 px-2 py-1.5 min-h-[5.25rem]">
                      <p className="text-xs font-semibold text-neutral-400">{fmtCellDay(iso)}</p>
                      <p className="text-[11px] text-neutral-400 mt-0.5">{iso < firstIso ? "Previous cutoff" : "Next cutoff"}</p>
                    </div>
                  );
                }
                const d = days[iso];
                const m = dayModels[iso];
                const sel = selectedDay === iso;
                const noData = d.status === "off";
                const row = simpleRowOf(m);
                const ot = otChipFor(iso, m);
                // Decided days carry their paid value (the big number) — no clocked hours or flags then
                const sub = d.status === "approved" ? "Approved"
                  : d.status === "excluded" ? "Excluded · not paid"
                  : row
                  ? (row.staff.inState.kind === "late" ? `late ${fmtDur(row.staff.inState.mins)}` : row.staff.outState.kind === "noOut" ? "no clock-out" : `${fmtH(m.clocked)} clocked`)
                  : m && m.clocked > 0 ? `${fmtH(m.clocked)} clocked` : noData ? (iso > todayIso ? "Upcoming" : "Day off") : DAY_NOTE[d.status] || "";
                const tone = sel
                  ? "border-2 border-orange-600 bg-orange-50 ring-2 ring-orange-100 dark:bg-orange-950/30 dark:ring-orange-950"
                  : noData ? "border border-neutral-100 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900/40"
                  : d.status === "approved" ? "border border-green-200 bg-green-50 dark:border-green-900 dark:bg-green-950/20"
                  : d.status === "excluded" ? "border border-neutral-200 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900/60"
                  : d.status === "conflict" ? "border border-red-300 bg-white dark:border-red-900 dark:bg-neutral-900"
                  : d.status === "leave" ? "border border-blue-200 bg-blue-50 dark:border-blue-900 dark:bg-blue-950/20"
                  : "border border-orange-200 bg-white dark:border-orange-900/60 dark:bg-neutral-900";
                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => (noData ? setSelectedDay(iso) : pickDay(iso))}
                    aria-pressed={sel}
                    className={`text-left rounded-md px-2 py-1.5 min-h-[5.25rem] min-w-0 overflow-hidden flex flex-col gap-0.5 transition-shadow hover:ring-2 hover:ring-orange-200 dark:hover:ring-orange-900 ${tone}`}
                  >
                    <span className="flex items-center justify-between w-full">
                      <strong className="text-xs text-neutral-800 dark:text-neutral-200">{fmtCellDay(iso)}</strong>
                      <span className="inline-flex items-center gap-1">
                        {dayHasPhoto(d) && <Camera className="w-3 h-3 text-neutral-400" aria-label="Face photo" />}
                        <span className={`w-2 h-2 rounded-full ${STATUS_DOT[d.status] || "hidden"}`} />
                      </span>
                    </span>
                    {!noData && m && (
                      <span className={`text-base font-bold leading-tight ${
                        d.status === "approved" ? "text-green-800 dark:text-green-300" : d.status === "excluded" ? "text-neutral-400 line-through" : "text-neutral-900 dark:text-neutral-100"
                      }`}>{fmtH(m.paying)}</span>
                    )}
                    <span className="text-[11px] text-neutral-500 leading-snug truncate" title={sub}>{sub}</span>
                    {ot && <span className={`self-start mt-auto px-1.5 py-px rounded text-[10px] leading-tight font-bold whitespace-nowrap ${ot.cls}`}>{ot.text}</span>}
                    {!ot && d.training && <span className="self-start mt-auto text-[10px] font-semibold text-amber-700 dark:text-amber-400">Training</span>}
                  </button>
                );
              })}
              <div className="rounded-md bg-orange-50 dark:bg-orange-950/30 px-2 py-1.5 min-h-[5.25rem] flex flex-col gap-0.5 text-[11px] leading-snug text-neutral-600 dark:text-neutral-300">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-orange-800/70 dark:text-orange-200/70">Paying</span>
                <span className="text-base font-bold text-orange-800 dark:text-orange-200 leading-tight">{pay > 0 ? fmtH(pay) : allAhead ? "—" : "0h"}</span>
                <span className="mt-auto">{otW > 0 ? `+${fmtH(otW)} OT · ` : ""}{waiting > 0 ? `${fmtH(waiting)} waiting` : allAhead ? "upcoming" : "all decided"}</span>
              </div>
              {expand && (
                <div className="col-span-full rounded-xl border-2 border-orange-300 dark:border-orange-900 bg-white dark:bg-neutral-900 shadow-md p-4 my-1">
                  {renderDayPanel("inline")}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );

  // ── In-page List: this employee's days ──────────────────────────────────
  const renderDayList = () => {
    const cols = "grid grid-cols-[7rem_minmax(0,1fr)_minmax(0,1fr)_4.5rem_6.5rem_5.5rem_minmax(0,17rem)] gap-2.5 items-center";
    return (
      <div className="overflow-x-auto">
        <div className="min-w-[860px] text-sm">
          <div className={`${cols} px-2.5 py-2 rounded-lg bg-neutral-50 dark:bg-neutral-900/60 text-xs font-semibold text-neutral-500`}>
            <span>Day</span><span>Clock in</span><span>Clock out</span><span>Clocked</span><span>Overtime</span><span>Paying</span><span>Decision</span>
          </div>
          {periodDays.map((pd) => {
            const iso = pd.isoDate;
            const d = days[iso], m = dayModels[iso];
            const row = simpleRowOf(m);
            const sel = selectedDay === iso;
            const ot = otChipFor(iso, m);
            if (!d || d.status === "off") {
              return (
                <div key={iso} className={`${cols} px-2.5 py-2 border-b border-neutral-100 dark:border-neutral-800 text-neutral-400`}>
                  <span className="font-semibold">{fmtIsoDay(iso)}</span>
                  <span className="col-span-6">{iso > todayIso ? "Upcoming" : "Day off · no punches"}</span>
                </div>
              );
            }
            const st = row?.rec.localStatus;
            const inN = row ? inNote(row.staff.inState) : null;
            const outN = row ? outNote(row.staff.outState) : null;
            return (
              <div key={iso}>
                <div className={`${cols} px-2.5 py-2 border-b border-neutral-100 dark:border-neutral-800 ${sel ? "bg-orange-50 dark:bg-orange-950/20" : ""}`}>
                  <button type="button" onClick={() => pickDay(iso)} aria-expanded={sel} className="text-left font-bold inline-flex items-center gap-1.5 text-neutral-900 dark:text-neutral-100">
                    <span className={`w-2 h-2 rounded-full flex-shrink-0 ${STATUS_DOT[d.status] || "hidden"}`} />
                    {fmtIsoDay(iso)}
                    <ChevronDown className={`w-3 h-3 text-neutral-400 transition-transform ${sel ? "rotate-180" : ""}`} />
                  </button>
                  {row ? (
                    <>
                      <span><strong>{fmtTime(row.staff.rawIn, tz)}</strong> <span className={`text-xs ${inN.tone}`}>{inN.text}</span></span>
                      <span>{row.staff.rawOut ? <><strong>{fmtTime(row.staff.rawOut, tz)}</strong> <span className={`text-xs ${outN.tone}`}>{outN.text}</span></> : <span className="text-xs text-red-600 dark:text-red-400 font-semibold">no clock-out</span>}</span>
                    </>
                  ) : (
                    <span className="col-span-2 text-neutral-500 text-xs">{dayModel && sel ? "" : "Open the day for details"}</span>
                  )}
                  <span className="font-semibold">{m?.clocked > 0 ? fmtH(m.clocked) : "—"}</span>
                  <span>{ot ? <span className={`px-1.5 rounded text-[11px] font-bold ${ot.cls}`}>{ot.text}</span> : <span className="text-neutral-400">—</span>}</span>
                  <span className={`font-bold ${d.status === "approved" ? "text-green-700 dark:text-green-400" : d.status === "excluded" ? "text-neutral-400" : ""}`}>{m ? fmtH(m.paying) : "—"}</span>
                  <span className="flex items-center gap-1.5">
                    {row && !st && isOpenPeriod && row.staff.outState.kind !== "noOut" ? (
                      <>
                        {isDaily && withOtHoursOf(m) > dailyThr + 0.005 ? (
                          <>
                            <button type="button" disabled={PAUSED || busy} title={PAUSED ? PAUSE_TIP : ""} onClick={() => { setSelectedDay(iso); decideDay(iso, row, "ot"); }} className="h-8 px-2.5 rounded-md bg-orange-700 text-white text-xs font-semibold whitespace-nowrap disabled:opacity-40 dark:bg-orange-600">Approve + OT</button>
                            <button type="button" disabled={PAUSED || busy} title={PAUSED ? PAUSE_TIP : ""} onClick={() => { setSelectedDay(iso); decideDay(iso, row, "reg"); }} className="h-8 px-2.5 rounded-md border border-neutral-300 bg-white text-xs font-semibold whitespace-nowrap disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-900">No OT</button>
                          </>
                        ) : (
                          <button type="button" disabled={PAUSED || busy} title={PAUSED ? PAUSE_TIP : ""} onClick={() => { setSelectedDay(iso); decideDay(iso, row, "approve"); }} className="h-8 px-3 rounded-md bg-orange-700 text-white text-xs font-semibold disabled:opacity-40 dark:bg-orange-600">Approve</button>
                        )}
                        {row.rec.actions?.includes("exclude") && (
                          <button type="button" disabled={PAUSED || busy} title={PAUSED ? PAUSE_TIP : "Exclude"} onClick={() => { setSelectedDay(iso); setExTarget({ row, suggested: null, iso }); setExChoice(""); setExNote(""); }} className="h-8 px-2.5 rounded-md border border-red-200 bg-white text-red-700 text-xs font-semibold disabled:opacity-40 dark:border-red-900 dark:bg-neutral-900 dark:text-red-400">Exclude</button>
                        )}
                      </>
                    ) : row && st ? (
                      <>
                        <span className={`flex-1 text-xs font-semibold ${st === "excluded" ? "text-neutral-500" : "text-green-700 dark:text-green-400"}`}>{st === "excluded" ? "✕ Excluded" : `✓ Approved${modeLabel(row.rec) ? ` · ${modeLabel(row.rec)}` : ""}`}</span>
                        {isOpenPeriod && <TextLink disabled={PAUSED} onClick={() => resetDay(row)}>Reset to pending</TextLink>}
                      </>
                    ) : (
                      <TextLink onClick={() => pickDay(iso)}>{sel ? "Close" : "Open"}</TextLink>
                    )}
                  </span>
                </div>
                {sel && openIn === "inline" && (
                  <div className="my-2 rounded-xl border-2 border-orange-300 dark:border-orange-900 bg-white dark:bg-neutral-900 shadow-md p-4">
                    {renderDayPanel("inline")}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const empPendingOT = emp?.pendingOTHours || 0;

  return (
    <OtPreApprovalContext.Provider value={r.otPre}>
    <FacePhotoProvider value={facePhotos}>
    <div className="min-h-screen bg-neutral-50 dark:bg-neutral-950">
      <Toaster position="top-center" />

      {/* ── Header ── */}
      <div className="sticky top-0 z-30 bg-white dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800">
        <div className="flex items-center justify-between gap-4 flex-wrap px-4 sm:px-6 py-3">
          <div className="flex items-center gap-3 min-w-0 flex-wrap">
            <Button variant="outline" size="icon" className="h-9 w-9 flex-shrink-0" onClick={() => router.push("/dashboard/company/cutoff-periods")} aria-label="Back to cutoff periods">
              <ArrowLeft className="w-4 h-4" />
            </Button>
            <div className="min-w-0">
              <p className="text-xs text-neutral-500 truncate">Cutoff periods / {getDepartmentName(cutoff?.departmentId)}</p>
              <h1 className="sr-only">{fmtRange(cutoff?.periodStart, cutoff?.periodEnd)}</h1>
              <CutoffSwitcher
                token={token}
                currentId={cutoffId}
                current={cutoff}
                getDepartmentName={getDepartmentName}
                title={fmtRange(cutoff?.periodStart, cutoff?.periodEnd)}
                onNavigate={(id) => router.push(`/dashboard/company/cutoff-periods/${id}/review`)}
              />
            </div>
            <Badge className="border-0 bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400 whitespace-nowrap capitalize">
              {cutoff?.status || "open"} · Pays {fmtShortDate(cutoff?.paymentDate)}
            </Badge>
            {ruleLabel && (
              <Badge className="border-0 bg-orange-100 text-orange-800 dark:bg-orange-950/40 dark:text-orange-300 whitespace-nowrap gap-1">
                <TrendingUp className="w-3 h-3" /> OT rule · {ruleLabel}
              </Badge>
            )}
            <CutoffHistoryButton cutoff={cutoff} />
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right text-xs leading-tight text-neutral-500">
              <p><strong className="text-orange-800 dark:text-orange-300">{fmtH(headerOT)}</strong> OT to decide</p>
              <p><strong className="text-neutral-900 dark:text-neutral-100">{headerLeft}</strong> day{headerLeft === 1 ? "" : "s"} left to review</p>
            </div>
            {refreshingOT && <Loader2 className="w-4 h-4 animate-spin text-neutral-400" aria-label="Updating overtime" />}
            {isOpenPeriod && (
              isAdmin && !PREVIEW && (
                <CutoffSyncButton
                  token={token}
                  cutoffId={cutoffId}
                  tz={tz}
                  lastSync={cutoff?.lastSync || null}
                  onRunningChange={setSyncRunning}
                  onDone={async () => { await refreshApprovals(); refreshOTBlocks(); facePhotos?.reload?.(); }}
                />
              )
            )}
            {/* Finalize / Lock / Reopen live on the cutoff list (Main Menu): status decisions for the
                department are made there, not on the review page (Carlo, 2026-11-27). */}
          </div>
        </div>
      </div>

      {PREVIEW && (
        <div className="mx-4 sm:mx-6 mt-4 rounded-lg border border-orange-200 bg-orange-50 dark:border-orange-900 dark:bg-orange-950/20 px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap">
          <p className="text-sm text-orange-900 dark:text-orange-200">
            <strong>Preview of the new Calendar view.</strong> Approvals, exclusions and overtime decisions still happen in the List view.
          </p>
          <Button size="sm" variant="outline" className="bg-white dark:bg-neutral-900" onClick={() => { window.location.href = listViewHref(); }}>
            Open List view
          </Button>
        </div>
      )}

      <div className="grid lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_340px] gap-4 p-4 sm:p-6 items-start">
        {/* ── LEFT: employee summary + calendar ── */}
        {!emp ? (
          <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-10 text-center text-neutral-500">
            No employees in this cutoff yet.
          </div>
        ) : (
          <div className="space-y-3 min-w-0">
            {/* Summary */}
            <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-4 py-3 flex items-center gap-4 flex-wrap">
              <Avatar emp={emp} size="w-10 h-10 text-sm" />
              <div className="flex-1 min-w-[160px]">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg font-bold text-neutral-900 dark:text-neutral-100">{emp.name}</h2>
                  {emp.isDriver && <Chip kind="neutral">Driver/Aide</Chip>}
                  {emp.fixedHours && <Chip kind="neutral">Fixed hours</Chip>}
                </div>
                <p className="text-xs text-neutral-500">
                  {totals.daysLogged} day{totals.daysLogged === 1 ? "" : "s"} logged · {totals.toReview} to review · {totals.leaves} leave
                </p>
              </div>
              {isOpenPeriod && cleanIsos.length > 0 && (
                <button
                  type="button"
                  onClick={approveClean}
                  disabled={PAUSED || bulkBusy || !cleanIsos.length}
                  title={PAUSED ? PAUSE_TIP : "Approves days with one on-time punch, a clock-out and no overtime. The rest need a look."}
                  className="h-9 px-3 rounded-lg border border-green-300 bg-green-50 text-green-800 text-sm font-semibold whitespace-nowrap inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed dark:border-green-900 dark:bg-green-950/30 dark:text-green-300"
                >
                  {bulkBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  Approve {cleanIsos.length} clean day{cleanIsos.length === 1 ? "" : "s"} · {Math.max(0, totals.toReview - cleanIsos.length)} need a look
                </button>
              )}
              <div className="flex items-stretch">
                {[
                  { k: "Approved", v: fmtH(totals.approved), cls: "text-green-700 dark:text-green-400" },
                  { k: "Waiting", v: fmtH(totals.waiting), cls: "text-amber-800 dark:text-amber-300" },
                  { k: "OT to decide", v: fmtH(empPendingOT), cls: empPendingOT > 0 ? "text-orange-700 dark:text-orange-400" : "text-neutral-400" },
                  { k: "Clocked", v: fmtH(totals.clocked), cls: "text-neutral-900 dark:text-neutral-100" },
                ].map((s) => (
                  <div key={s.k} className="text-right pl-4 ml-4 first:ml-0 first:pl-0 border-l first:border-l-0 border-neutral-100 dark:border-neutral-800">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">{s.k}</p>
                    <p className={`text-xl font-bold leading-tight ${s.cls}`}>{s.v}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* Cutoff-basis OT: one decision per employee for the whole period */}
            {isCutoffBasis && periodBlock && (
              <section className="rounded-xl border border-orange-200 dark:border-orange-900 bg-orange-50/60 dark:bg-orange-950/20 px-4 py-3 flex items-center gap-3 flex-wrap text-sm">
                <span className="flex-1 min-w-[220px]">
                  <strong>{fmtH(otHoursOf(periodBlock))} OT</strong>
                  <span className="text-neutral-600 dark:text-neutral-300"> · past {fmtH(periodBlock.breakdown?.threshold ?? cutoffOtThresholdHours)} in the cutoff ({fmtH(periodBlock.breakdown?.totalHours)} approved)</span>
                </span>
                {blockStatus(periodBlock) === "pending" && isOpenPeriod ? (
                  <>
                    <Button size="sm" className="bg-orange-700 hover:bg-orange-800 text-white dark:bg-orange-600" disabled={PAUSED} title={PAUSED ? PAUSE_TIP : ""} onClick={() => doOTBlock(periodBlock.id, "approve")}>Approve OT</Button>
                    <Button size="sm" variant="outline" disabled={PAUSED} title={PAUSED ? PAUSE_TIP : ""} onClick={() => doOTBlock(periodBlock.id, "exclude")}>No OT</Button>
                  </>
                ) : (
                  <Chip kind={blockStatus(periodBlock) === "approved" ? "ok" : "neutral"}>{blockStatus(periodBlock) === "approved" ? "✓ OT approved" : "No OT"}</Chip>
                )}
              </section>
            )}

            {/* The shift on file may be wrong */}
            {shiftHint && !hintDismissed[emp.id] && (
              <div className="flex items-center gap-2.5 rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/20 px-3 py-2 text-sm text-amber-900 dark:text-amber-200 flex-wrap">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span className="flex-1 min-w-[220px]">
                  Clocked in about {shiftHint.hours}h after the scheduled start on {shiftHint.near} of {shiftHint.worked} days. The shift on file may be wrong. Fixing it would clear most of these late flags.
                </span>
                <Button size="sm" variant="outline" className="bg-white dark:bg-neutral-900 border-amber-300 dark:border-amber-800" onClick={() => router.push("/dashboard/company/schedules")}>Check schedule</Button>
                <button type="button" aria-label="Dismiss" className="text-amber-700 hover:text-amber-900 dark:text-amber-400" onClick={() => setHintDismissed((h) => ({ ...h, [emp.id]: true }))}><X className="w-4 h-4" /></button>
              </div>
            )}

            {/* Calendar / List */}
            <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3.5 py-2.5 border-b border-neutral-100 dark:border-neutral-800 text-xs text-neutral-500">
                <Segmented
                  label="View"
                  value={view}
                  onChange={changeView}
                  options={[
                    { value: "list", label: "List", icon: <ListIcon className="w-3.5 h-3.5" /> },
                    { value: "calendar", label: "Calendar", icon: <CalendarDays className="w-3.5 h-3.5" /> },
                  ]}
                />
                <span className="inline-flex items-center gap-2">
                  Open a day in
                  <Segmented
                    label="Open a day in"
                    value={openIn}
                    onChange={changeOpenIn}
                    options={[
                      { value: "side", label: "Side panel", title: "Open the day on the right, next to your team" },
                      { value: "inline", label: "Inline", title: "Open the day right under its week" },
                    ]}
                  />
                </span>
                <span className="flex-1" />
                <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-500" />To review</span>
                <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-green-600" />Approved</span>
                <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-neutral-400" />Excluded</span>
                {isDaily && (
                  <span className="inline-flex items-center gap-1.5"><span className="px-1 rounded bg-orange-700 text-white text-[10px] font-bold dark:bg-orange-600">OT</span>Past {dailyThr}h, needs a decision</span>
                )}
              </div>
              <div className="p-3">
                {view === "calendar" ? renderCalendar() : renderDayList()}
              </div>
            </section>
          </div>
        )}

        {/* ── RIGHT: day (Side panel) + employees ── */}
        <aside className="space-y-3 lg:sticky lg:top-20 min-w-0">
          {emp && openIn === "side" && (
            <section aria-label="Day review" className="rounded-xl border-2 border-orange-300 dark:border-orange-900 bg-white dark:bg-neutral-900 shadow-sm p-4 max-h-[75vh] overflow-y-auto">
              {renderDayPanel("side")}
            </section>
          )}

          <section aria-label="Employees" className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden">
            <div className="p-3 space-y-2 border-b border-neutral-100 dark:border-neutral-800">
              <EmployeeSearch
                value={search}
                onChange={setSearch}
                total={employees.length}
                filters={[
                  { key: "ot", label: "Has OT", hint: "OT waiting for a decision", on: otOnly, set: setOtOnly, count: employees.filter((e) => e.pendingOTHours > 0 || (e.otBlocks || []).length > 0).length },
                  { key: "review", label: "To review", hint: "Days still to decide", on: openOnly, set: setOpenOnly, count: employees.filter((e) => e.toReview > 0).length },
                ]}
              />
              <p className="text-xs text-neutral-500">
                Showing {visibleEmployees.length} of {employees.length} · {employees.filter((e) => e.worked > 0 && e.toReview === 0).length} fully approved
              </p>
            </div>
            <div className={openIn === "side" ? "max-h-[45vh] overflow-y-auto" : "max-h-[75vh] overflow-y-auto"}>
              {visibleEmployees.length === 0 ? (
                <p className="text-sm text-neutral-500 text-center py-8">No one matches.</p>
              ) : visibleEmployees.map((e) => {
                const active = emp?.id === e.id;
                const pctDone = e.worked ? Math.round((e.decided / e.worked) * 100) : 0;
                return (
                  <button
                    key={e.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => { setSelectedId(e.id); setSelectedDay(null); setShowDetail(false); setLastAction(null); }}
                    className={`w-full flex items-center gap-2.5 pl-2.5 pr-3 py-2.5 text-left border-b border-neutral-100 dark:border-neutral-800 last:border-b-0 border-l-[3px] transition-colors ${
                      active ? "bg-orange-50 border-l-orange-600 dark:bg-orange-950/20" : "border-l-transparent hover:bg-neutral-50 dark:hover:bg-neutral-800/40"
                    }`}
                  >
                    <Avatar emp={e} size="w-8 h-8 text-xs" />
                    <span className="flex-1 min-w-0 flex flex-col gap-1">
                      <span className="flex justify-between gap-2">
                        <strong className="text-sm truncate text-neutral-900 dark:text-neutral-100">{e.name}</strong>
                        <span className={`text-xs whitespace-nowrap ${e.pendingOTHours > 0 ? "text-orange-700 dark:text-orange-400 font-semibold" : "text-neutral-500"}`}>
                          {e.pendingOTHours > 0 ? `${fmtH(e.pendingOTHours)} OT to decide` : "no OT pending"}
                        </span>
                      </span>
                      <span className="block h-1 rounded bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
                        {/* width = share of worked days already decided */}
                        <span className="block h-full bg-green-600" style={{ width: `${pctDone}%` }} />
                      </span>
                      <span className="text-xs text-neutral-500 truncate">{e.decided} of {e.worked} days approved · {fmtH(e.clockedTotal)} clocked</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {openIn === "inline" && (
            <p className="rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 px-3 py-2 text-xs text-neutral-500">
              Inline: the day opens right under its week. Click it again to close. Switch to Side panel to keep it on the right.
            </p>
          )}
        </aside>
      </div>

      {/* ── Multi-shift day: pick the shift for Scheduled (server: SHIFT_REQUIRED) ── */}
      <Dialog open={!!shiftPick} onOpenChange={(open) => { if (!open) setShiftPick(null); }}>
        <DialogContent className="w-[92vw] sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle className="text-base">Which shift is this?</DialogTitle>
            <DialogDescription>
              {shiftPick && <>{emp?.name} · {fmtIsoDay(shiftPick.iso)} has more than one shift. Scheduled pays the full shift you pick.</>}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {shiftPick?.shifts.map((sh) => {
              const zone = sh.timeZone || tz;
              const punchIn = shiftPick.row.staff?.rawIn || shiftPick.row.rec.rawTimeIn;
              const day = punchIn ? new Date(punchIn).toLocaleDateString("en-CA", { timeZone: zone }) : null;
              const startIso = day && sh.startTime ? fromCompanyTzInput(`${day}T${shiftHHMM(sh.startTime)}`, zone) : null;
              let endIso = day && sh.endTime ? fromCompanyTzInput(`${day}T${shiftHHMM(sh.endTime)}`, zone) : null;
              if (startIso && endIso && (sh.crossesMidnight || new Date(endIso) <= new Date(startIso))) {
                endIso = fromCompanyTzInput(`${isoAddDays(day, 1)}T${shiftHHMM(sh.endTime)}`, zone);
              }
              return (
                <button
                  key={sh.id}
                  type="button"
                  onClick={() => { const p = shiftPick; setShiftPick(null); decideDay(p.iso, p.row, p.kind, sh.id); }}
                  className="w-full text-left rounded-lg border border-neutral-200 dark:border-neutral-800 px-3 py-2.5 hover:border-orange-400 hover:bg-orange-50/50 dark:hover:bg-orange-950/20"
                >
                  <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">{sh.shiftName || "Shift"}</p>
                  {startIso && endIso && (
                    <p className="text-xs text-neutral-600 dark:text-neutral-300">
                      {fmtTime(startIso, tz)} – {fmtTime(endIso, tz)}
                      {zone !== tz && <span className="text-neutral-400"> · {fmtTime(startIso, zone)} – {fmtTime(endIso, zone)} {zoneCity(zone)} time</span>}
                    </p>
                  )}
                </button>
              );
            })}
          </div>
          <div className="flex justify-end pt-1">
            <Button variant="outline" onClick={() => setShiftPick(null)}>Cancel</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Exclude (Calendar page) ── */}
      <Dialog open={!!exTarget} onOpenChange={(open) => { if (!open && !exBusy) setExTarget(null); }}>
        <DialogContent className="w-[92vw] sm:max-w-[520px] max-h-[90vh] overflow-y-auto">
          {exTarget && (() => {
            const row = exTarget.row;
            const exModel = exTarget.iso ? dayModels[exTarget.iso] : dayModel;
            const segPay = exModel ? exModel.payOf(row) : 0;
            const punches = row.kind === "segment"
              ? `${fmtTime(row.actIn, tz)} – ${row.actOut ? fmtTime(row.actOut, tz) : "no clock-out"}`
              : `${row.actInText} – ${row.actOutText}`;
            const choices = [
              ...EXCLUDE_CHOICES.filter((c) => c.id === exTarget.suggested),
              ...EXCLUDE_CHOICES.filter((c) => c.id !== exTarget.suggested && (c.id !== "early_regular" || row.earlyRegular)),
            ];
            return (
              <>
                <DialogHeader>
                  <div className="flex items-start gap-3">
                    <span className="w-9 h-9 rounded-lg border border-red-200 bg-red-50 text-red-600 dark:border-red-900 dark:bg-red-950/30 flex items-center justify-center flex-shrink-0 font-bold">✕</span>
                    <div className="min-w-0 text-left">
                      <DialogTitle className="text-base">Exclude {row.label}?</DialogTitle>
                      <DialogDescription className="mt-0.5">
                        {emp?.name} · {fmtIsoDay(exTarget.iso || selectedDay)} · this {row.kind === "segment" ? "segment" : "punch"} won't be paid. The reason goes to the audit log.
                      </DialogDescription>
                    </div>
                  </div>
                </DialogHeader>

                <div className="grid grid-cols-3 rounded-lg border border-neutral-200 dark:border-neutral-800 divide-x divide-neutral-200 dark:divide-neutral-800 text-sm">
                  <div className="px-3 py-2"><p className="text-xs text-neutral-500">Window</p><p className="font-semibold">{row.windowText}</p></div>
                  <div className="px-3 py-2"><p className="text-xs text-neutral-500">Punches</p><p className="font-semibold">{punches}</p></div>
                  <div className="px-3 py-2"><p className="text-xs text-neutral-500">This {row.kind === "segment" ? "segment" : "punch"}</p><p className="font-semibold">{fmtH(segPay)} → <span className="text-red-600 dark:text-red-400">0h</span></p></div>
                </div>

                <div className="space-y-2">
                  <p className="text-sm font-semibold">Reason <span className="text-red-600">*</span></p>
                  {choices.map((c) => {
                    const sel = exChoice === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setExChoice(c.id)}
                        className={`w-full text-left rounded-lg border px-3 py-2.5 flex items-start gap-2.5 transition-colors ${
                          sel ? "border-red-400 bg-red-50 dark:border-red-800 dark:bg-red-950/20" : "border-neutral-200 hover:border-neutral-300 dark:border-neutral-800"
                        }`}
                      >
                        <span className={`mt-0.5 w-3.5 h-3.5 rounded-full border flex items-center justify-center flex-shrink-0 ${sel ? "border-red-600" : "border-neutral-400"}`}>
                          {sel && <span className="w-1.5 h-1.5 rounded-full bg-red-600" />}
                        </span>
                        <span className="min-w-0">
                          <span className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">{c.label}</span>
                            {c.id === exTarget.suggested && <Chip kind="grace">Suggested</Chip>}
                          </span>
                          <span className="block text-xs text-neutral-500 mt-0.5">{c.desc(row)}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-1.5">
                  <p className="text-sm font-semibold">Note {exChoice === "other"
                    ? <span className="text-red-600">*</span>
                    : <span className="font-normal text-neutral-500">(optional)</span>}</p>
                  <Textarea value={exNote} onChange={(e) => setExNote(e.target.value)} placeholder="Anything the audit log should know" rows={3} />
                </div>

                <div className="border-t border-neutral-200 dark:border-neutral-800 pt-3 space-y-3">
                  <p className="text-xs text-neutral-500">Logged with your name and time · can be undone</p>
                  <div className="flex gap-2">
                    <Button variant="outline" onClick={() => setExTarget(null)} disabled={exBusy}>Cancel</Button>
                    <Button onClick={submitExclude} disabled={!exChoice || exBusy || (exChoice === "other" && !exNote.trim())} className="bg-red-600 hover:bg-red-700 text-white gap-1.5">
                      {exBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Exclude {row.label}
                    </Button>
                  </div>
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>
      <CutoffReviewDialogs r={r} skip={["exclude"]} />
      {/* BB-141: face photo opens on top of the page (5-minute link, never a new tab) */}
      <FacePhotoViewer fp={facePhotos} token={token} timeZone={tz} />
    </div>
    </FacePhotoProvider>
    </OtPreApprovalContext.Provider>
  );
}
