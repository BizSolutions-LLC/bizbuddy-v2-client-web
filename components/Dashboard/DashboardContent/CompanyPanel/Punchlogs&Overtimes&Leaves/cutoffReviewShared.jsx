// components/Dashboard/DashboardContent/CompanyPanel/Punchlogs&Overtimes&Leaves/cutoffReviewShared.jsx
// BB-121: data, record building, actions and dialogs shared by the two cutoff review pages —
// List Type (CutoffReview.jsx) and Calendar Type (CutoffReviewCalendar.jsx).
// Moved out of CutoffReview.jsx unchanged (plus segmentStartIso/segmentEndIso on segment records).
"use client";

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft, Car, ChevronRight, CircleDot, Lock, CheckCircle2, Clock, AlertTriangle, Timer,
  Check, X, Pencil, XCircle, Zap, GitMerge, CalendarCheck, ChevronDown, Search, Loader2,
  LayoutList, AlertCircle, CalendarX, Info, FileText, RefreshCw, RotateCcw, GraduationCap,
  Plus, ShieldAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import ModalPortal from "@/components/ui/modal-portal";
import { toast } from "sonner";
import useAuthStore from "@/store/useAuthStore";
import { fromZonedTime } from "date-fns-tz";
import { useCutoffFacePhotos } from "./cutoffFacePhotos"; // BB-141
import OtDecisionDialog from "@/components/common/OtDecisionDialog"; // BB-161
import { fmtOtHours } from "@/lib/otRequestsApi"; // BB-161

// BB-146 — record `detail` strings are rendered as HTML (dangerouslySetInnerHTML in CutoffReview.jsx).
// Any text typed by users (e.g. leave type names) must go through escapeHtml before it's put in them,
// so it shows as text and can never run as a script.
function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// ─────────────────────────────────────────────────────────────────────────────
// CONSTANTS
// ─────────────────────────────────────────────────────────────────────────────
const STATUS_CONFIG = {
  open:      { label: "Open",      icon: CircleDot,    color: "bg-green-100 text-green-700 border-green-200 dark:bg-green-900/30 dark:text-green-400" },
  locked:    { label: "Locked",    icon: Lock,         color: "bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400" },
  processed: { label: "Processed", icon: CheckCircle2, color: "bg-blue-100  text-blue-700  border-blue-200  dark:bg-blue-900/30  dark:text-blue-400"  },
};

const ROW_TYPE_CONFIG = {
  punch:       { label: "Punch",    icon: Clock,         rowBg: "bg-white dark:bg-neutral-900",                     typeColor: "text-blue-600",    typeBg: "bg-blue-50  dark:bg-blue-900/20"   },
  leave:       { label: "Leave",    icon: CalendarCheck, rowBg: "bg-green-50 dark:bg-green-900/10",                 typeColor: "text-green-600",   typeBg: "bg-green-50 dark:bg-green-900/30"  },
  rest:        { label: "Rest",     icon: X,             rowBg: "bg-neutral-50 dark:bg-neutral-800/40",             typeColor: "text-neutral-400", typeBg: "bg-neutral-100 dark:bg-neutral-800" },
  unscheduled: { label: "Punch",    icon: AlertTriangle, rowBg: "bg-amber-50  dark:bg-amber-900/10",                typeColor: "text-amber-600",   typeBg: "bg-amber-50 dark:bg-amber-900/30"  },
  conflict:    { label: "Conflict", icon: GitMerge,      rowBg: "bg-red-50    dark:bg-red-900/10",                  typeColor: "text-red-600",     typeBg: "bg-red-50   dark:bg-red-900/30"    },
  approved:    { label: "Punch",    icon: CheckCircle2,  rowBg: "bg-green-50  dark:bg-green-900/10",                typeColor: "text-green-600",   typeBg: "bg-green-50 dark:bg-green-900/30"  },
  excluded:    { label: "Punch",    icon: XCircle,       rowBg: "bg-neutral-50 dark:bg-neutral-800/40 opacity-60", typeColor: "text-neutral-400", typeBg: "bg-neutral-100"                     },
  absent:      { label: "Absent",   icon: CalendarX,     rowBg: "bg-neutral-50/60 dark:bg-neutral-900/20",          typeColor: "text-neutral-300", typeBg: "bg-neutral-100 dark:bg-neutral-800" },
  unsynced:    { label: "Punch",    icon: Clock,         rowBg: "bg-amber-50/50 dark:bg-amber-900/5",               typeColor: "text-amber-500",   typeBg: "bg-amber-50 dark:bg-amber-900/20"  },
};

const EXCLUDE_REASONS = [
  "Unscheduled punch — non-working day",
  "Duplicate entry",
  "Suspected invalid punch",
  "Leave takes precedence",
  "Data / system error",
  "Other",
];

const TAG_TOOLTIPS = {
  snap:         "Clock-in will snap to scheduled start — within the grace period.",
  late:         "Clocked in after the grace period ended. Late minutes flagged for review.",
  flag:         "This record has been flagged and needs attention.",
  ot:           "Approved overtime included. Extra hours added to total payable.",
  auto:         "System auto clock-out triggered — no manual clock-out recorded.",
  paidLeave:    "This leave day is fully paid — its hours are included in payable totals.",
  partialLeave: "Leave balance ran out mid-day — only part of this day's hours are paid and count toward payable totals.",
  unpaidLeave:  "This leave day is unpaid — no hours from it are included in payable totals.",
};

const SEGMENT_LABELS = { driver_am: "Driver AM", regular: "Regular", driver_pm: "Driver PM" };
const SEGMENT_ORDER  = { driver_am: 0, regular: 1, driver_pm: 2 };
const PUNCH_TYPE_LABELS = {
  DRIVER_AIDE:    "Driver/Aide",
  DRIVER_AIDE_AM: "Driver AM Only",
  DRIVER_AIDE_PM: "Driver PM Only",
  REGULAR:        "Regular",
  TRAINING:       "Training",
};

const formatDate = (d) => {
  if (!d) return "—";
  const [year, month, day] = d.slice(0, 10).split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-US", {
    month: "short", day: "numeric", year: "numeric",
  });
};

/**
 * Single source of truth for what counts as "Flagged" — a record needs attention if it's
 * unscheduled (or, when includeConflict, a conflict) or carries a tag actually classed "flag"
 * (e.g. "Left Xmin early", "Possible duplicate") — not merely informational tags like OT/late/
 * snap/auto. Conflict is opt-in since some UI (the card badge) shows conflicts as their own
 * separate red "Conflict" badge and would otherwise double up.
 */
const isRecordFlagged = (r, { includeConflict = false } = {}) => {
  const hasFlagTag = (item) => item.tags?.some((t) => t.cls === "flag");
  const itemNeedsAttention = (item, unresolvedType) =>
    !item.localStatus && (item.type === unresolvedType || (includeConflict && item.type === "conflict") || hasFlagTag(item));

  if (r.type === "driver_group") return r.segments.some((s) => !s.localStatus && hasFlagTag(s));
  if (r.type === "punch_group")  return r.punches.some((p) => itemNeedsAttention(p, "unscheduled"));
  return itemNeedsAttention(r, "unscheduled");
};

/** Inline info tooltip — renders below the icon to avoid overflow clipping */
const InfoTooltip = ({ text, side = "bottom" }) => (
  <span className="relative group inline-flex items-center ml-0.5 cursor-help align-middle">
    <Info className="w-3 h-3 text-neutral-300 group-hover:text-neutral-500 transition-colors duration-100" />
    <span className={`
      pointer-events-none absolute z-[9999]
      ${side === "top"
        ? "bottom-full left-1/2 -translate-x-1/2 mb-2"
        : "top-full left-1/2 -translate-x-1/2 mt-2"}
      w-52 rounded-xl bg-neutral-900 text-white text-[11px] font-normal leading-relaxed
      px-3 py-2.5 shadow-2xl
      opacity-0 group-hover:opacity-100 scale-95 group-hover:scale-100
      transition-all duration-150 origin-top
      whitespace-normal break-words
    `}>
      {text}
      <span className={`
        absolute left-1/2 -translate-x-1/2
        ${side === "top"
          ? "top-full border-4 border-transparent border-t-neutral-900"
          : "bottom-full border-4 border-transparent border-b-neutral-900"}
      `} />
    </span>
  </span>
);

const formatDateTime = (d, tz = "UTC") =>
  d ? new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: tz }) : "—";

/** Converts a UTC ISO string to a "YYYY-MM-DDTHH:mm" value in the company timezone for datetime-local inputs. */
const toCompanyTzInput = (isoStr, tz) => {
  if (!isoStr || !tz) return isoStr?.slice(0, 16) ?? "";
  try {
    const d = new Date(isoStr);
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hour12: false,
    });
    const p = Object.fromEntries(fmt.formatToParts(d).map(({ type, value }) => [type, value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour === "24" ? "00" : p.hour}:${p.minute}`;
  } catch {
    return isoStr?.slice(0, 16) ?? "";
  }
};

/** Converts a "YYYY-MM-DDTHH:mm" input value (in the company timezone) back to a UTC ISO string. */
const fromCompanyTzInput = (localStr, tz) => {
  if (!localStr || !tz) return new Date(localStr).toISOString();
  try {
    return fromZonedTime(localStr, tz).toISOString();
  } catch {
    return new Date(localStr).toISOString();
  }
};

const fmtShiftTime = (d) => {
  if (!d) return null;
  // "HH:mm" time-only strings (from availableShifts) — parse locally, no timezone conversion needed
  if (/^\d{1,2}:\d{2}$/.test(d)) {
    const [h, m] = d.split(":").map(Number);
    return new Date(1970, 0, 1, h, m).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
  }
  return new Date(d).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "UTC" });
};

/**
 * BB-121: a shift ({ startTime, endTime "HH:mm", timeZone, crossesMidnight }) placed on the punch's
 * day in the shift's own zone. Returns { startIso, endIso, text, zoneText } where text is in the
 * company zone and zoneText is the shift's own times (only when its zone differs), or null.
 */
const shiftWindowFor = (shift, punchInIso, companyTz) => {
  if (!shift || !punchInIso || !/^\d{1,2}:\d{2}$/.test(shift.startTime || "") || !/^\d{1,2}:\d{2}$/.test(shift.endTime || "")) return null;
  const zone = shift.timeZone || companyTz || "UTC";
  const pad = (t) => t.padStart(5, "0");
  const day = new Date(punchInIso).toLocaleDateString("en-CA", { timeZone: zone });
  const startIso = fromCompanyTzInput(`${day}T${pad(shift.startTime)}`, zone);
  let endIso = fromCompanyTzInput(`${day}T${pad(shift.endTime)}`, zone);
  if (shift.crossesMidnight || new Date(endIso) <= new Date(startIso)) {
    const [y, m, d] = day.split("-").map(Number);
    const next = new Date(Date.UTC(y, m - 1, d + 1, 12)).toISOString().slice(0, 10);
    endIso = fromCompanyTzInput(`${next}T${pad(shift.endTime)}`, zone);
  }
  const t = (iso, z) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: z || undefined });
  const otherZone = companyTz && zone !== companyTz;
  return {
    startIso,
    endIso,
    text: `${t(startIso, companyTz)} – ${t(endIso, companyTz)}`,
    zoneText: otherZone ? `${fmtShiftTime(shift.startTime)} – ${fmtShiftTime(shift.endTime)} ${zone.split("/").pop().replace(/_/g, " ")} time` : null,
  };
};

/**
 * BB-121 / BB-112: what "Report a problem" puts in the Send Feedback panel — category Bug,
 * title "Cutoff · {employee} · {date}", and a description that starts with the ids and what
 * the page showed (one block per row), then an empty line for the sender's words.
 * rows: [{ timeLogId, approvalId, hours, status, label? }]
 */
const STATUS_WORD = { approved: "Approved", excluded: "Excluded", resolved: "Resolved" };
const buildCutoffReport = ({ cutoffId, empName, dateLabel, rows = [] }) => {
  const lines = [`cutoffPeriodId: ${cutoffId || "—"}`];
  rows.forEach((r) => {
    lines.push(`timeLogId: ${r.timeLogId || "—"} (approvalId: ${r.approvalId || "—"})${r.label ? ` · ${r.label}` : ""}`);
    lines.push(`Shown: ${parseFloat((Number(r.hours) || 0).toFixed(2))}h, ${STATUS_WORD[r.status] || "Pending"}`);
  });
  lines.push("", "");
  return {
    category: "bug",
    title: `Cutoff · ${empName || "Employee"} · ${dateLabel || "—"}`,
    description: lines.join("\n"),
  };
};

/** Returns [{isoDate, label}] for every day from periodStart to periodEnd (inclusive), labels in company timezone. */
// BB-169: one person's applied Holiday Leave from GET /approvals `holidayLeave`, by YYYY-MM-DD
export const holidayLeaveByIso = (rows, userId) => {
  const out = {};
  for (const g of rows || []) if (g?.userId === userId && g.date) out[String(g.date).slice(0, 10)] = g;
  return out;
};
export const fmtHLHours = (h) => `${parseFloat(Number(h || 0).toFixed(2))}h`;

// BB-168: a leave that covers only the part of the shift not worked — `partOfDay = { window, hours }`
// (window is null after an automatic shortening).

/** BB-168 (4c): the leave's time blocks, one string each (the server sends them comma-separated) */
export function partOfDayBlocks(pod) {
  const w = pod?.window;
  if (!w) return [];
  return typeof w === "string" ? w.split(",").map((x) => x.trim()).filter(Boolean) : [`${w.start ?? ""} – ${w.end ?? ""}`];
}

/** BB-168 (4c): the short form. One block → "10:00 AM – 2:45 PM · 4.75h"; several → "9.91h" (times are in Covers) */
export function partOfDayShort(pod) {
  if (!pod) return "";
  const blocks = partOfDayBlocks(pod);
  if (pod.hours == null) return blocks.length === 1 ? blocks[0] : blocks.length ? `${blocks.length} time blocks` : "rest of the shift";
  return blocks.length === 1 ? `${blocks[0]} · ${fmtHLHours(pod.hours)}` : fmtHLHours(pod.hours);
}

// ── BB-168 (4b / 4d): a shift partly or fully on approved leave ──
// `onLeave` (availableShifts[], segmentOnLeave) = null | { workedStart, workedEnd, workedHours }.
// Scheduled pays only the worked part; with nothing worked the server refuses it (SHIFT_ON_LEAVE).
export const fullyOnLeave = (onLeave) => !!onLeave && !(Number(onLeave.workedHours) > 0);
export const SHIFT_ON_LEAVE_MSG = "This shift is already paid by approved leave. Use Raw, or Exclude the punch.";

/** Line under a shift in the pickers; null on a normal shift */
export const shiftLeaveNote = (shift) => {
  if (!shift?.onLeave) return null;
  return fullyOnLeave(shift.onLeave)
    ? "On leave · already paid"
    : `Pays ${fmtHLHours(shift.onLeave.workedHours)} worked · the leave pays the rest`;
};

/**
 * What Scheduled can be approved against:
 *   blocked — every shift (or the segment) is fully on leave: Scheduled is disabled
 *   sole    — leave ruled out the other shifts, so the one left is sent without asking (null otherwise)
 */
export function schedulePick(rec) {
  if (rec?.segmentType != null) return { blocked: fullyOnLeave(rec.segmentOnLeave), sole: null };
  const shifts = rec?.availableShifts || [];
  const open = shifts.filter((s) => !fullyOnLeave(s.onLeave));
  return {
    blocked: shifts.length > 0 && open.length === 0,
    sole: open.length === 1 && shifts.some((s) => s.onLeave) ? open[0] : null,
  };
}

/** The shift a regular punch is shown against on a day with several: the only one left after leave (while
 *  pending), else the server's best match. Null on a one-shift day or when nothing matches. */
export function shownShiftOf(rec) {
  const shifts = rec?.availableShifts || [];
  if (shifts.length < 2) return null;
  const { sole } = schedulePick(rec);
  if (sole && !rec.localStatus) return sole;
  const sug = rec.suggestedShift;
  return sug ? { ...sug, onLeave: shifts.find((s) => s.id === sug.id)?.onLeave ?? sug.onLeave ?? null } : null;
}

const enumeratePeriodDays = (periodStart, periodEnd, tz = "UTC") => {
  if (!periodStart || !periodEnd) return [];
  const [sy, sm, sd] = periodStart.slice(0, 10).split("-").map(Number);
  const [ey, em, ed] = periodEnd.slice(0, 10).split("-").map(Number);
  const days = [];
  let cur = new Date(Date.UTC(sy, sm - 1, sd, 12));
  const endUtc = new Date(Date.UTC(ey, em - 1, ed, 12));
  while (cur <= endUtc) {
    const isoDate = cur.toISOString().slice(0, 10);
    const label   = cur.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz });
    days.push({ isoDate, label });
    cur = new Date(cur.getTime() + 86400000);
  }
  return days;
};

/**
 * Formats a bare "YYYY-MM-DD" date-only string (e.g. leaveDate) as a day label in the
 * company timezone. Anchors at noon UTC like enumeratePeriodDays — `new Date(dateStr +
 * "T00:00:00")` instead reinterprets the string as local midnight in the runtime's own
 * timezone, which can roll the label back a day once reformatted into a negative-UTC tz.
 */
const dateOnlyToLabel = (dateStr, tz = "UTC") => {
  const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz });
};

/** Classifies a leave day's pay status from its scheduled vs. actually-payable hours. */
const resolveLeavePayStatus = (payableHours, scheduledHours) => {
  if (payableHours <= 0) return "unpaid";
  if (payableHours >= scheduledHours) return "paid";
  return "partial";
};

// BB-104: B&C regular punches approve against a picked shift; with no shift on that date
// there's nothing to pick, so the Schedule button is disabled instead of doing nothing.
const NO_SHIFT_TOOLTIP = "No schedule assigned for this day. Assign a shift first, or use Approve Raw / Edit.";

// BB-105: "Left X min early" is suspended — the server's earlyMinutes reads misleadingly
// (e.g. "301.8min" with no schedule). Flip back to true once the server figure is fixed.
const SHOW_LEFT_EARLY_TAG = false;

// BB-105: "Too Early" and "Auto clock-out triggered" read inaccurately, so they were hidden.
// Display only — neither tag drives the Flagged badge or any filter. ("min late" is
// accurate and stays.)
// BB-130: "Auto clock-out triggered" is shown again in Cutoff Review only. "Too Early" stays
// hidden, and Employees Punch Logs keeps its own SHOW_AUTO_CLOCKOUT_FLAG off.
const SHOW_TOO_EARLY_TAG = false;
const SHOW_AUTO_CLOCKOUT_TAG = true;

// Records "Approve All Raw" would approve for one employee — shared by the bulk action
// and its BB-104 no-schedule confirmation so both always count the same set.
function collectBulkApprovable(emp, requiredAction) {
  const isApprovable = (r) =>
    !r.localStatus &&
    // BB-168: a punch whose shifts are all on leave can't go Scheduled (SHIFT_ON_LEAVE)
    !(requiredAction === "approve-schedule" && r.segmentType == null && r.scheduleBlocked) &&
    r.actions?.includes(requiredAction) &&
    !["conflict", "unscheduled"].includes(r.type);
  const out = [];
  emp.records.forEach((r) => {
    if (r.type === "driver_group") r.segments.forEach((s) => { if (isApprovable(s)) out.push(s); });
    else if (r.type === "punch_group") r.punches.forEach((p) => { if (isApprovable(p)) out.push(p); });
    else if (isApprovable(r)) out.push(r);
  });
  return out;
}

/**
 * BB-121: { [timeLogId]: { start, end } } — each punch's assigned shift times from GET /api/timelogs
 * (already loaded here for unsynced punches). /approvals sends only scheduledHours for regular punches,
 * so the Calendar page reads Staff shift times (e.g. 8:00 – 1:30) from here. customStart/EndTime wins.
 */
/**
 * BB-121: the leave request behind a leave day — /approvals already sends the whole Leave record
 * (no extra call). Shown in the Calendar's leave card; the approver's name isn't sent (id only).
 */
function leaveInfoOf(leaveRow) {
  const l = leaveRow?.leave || {};
  const num = (v) => (v == null ? null : Number(v));
  return {
    id:                l.id || null,
    type:              l.leaveType || null,
    startDate:         l.startDate ? String(l.startDate).slice(0, 10) : null,
    endDate:           l.endDate ? String(l.endDate).slice(0, 10) : null,
    status:            l.status || null,
    reason:            l.leaveReason || null,
    approverComments:  l.approverComments || l.secondaryApproverComments || null,
    isPaid:            l.isPaid !== false,
    paidHours:         num(l.actualPaidHours),
    unpaidHours:       num(l.actualUnpaidHours),
    requestedStart:    l.requestedStartTime || null,
    requestedEnd:      l.requestedEndTime || null,
  };
}

function buildShiftMap(rawLogs) {
  const map = {};
  (rawLogs || []).forEach((t) => {
    const list = t.userShifts?.length ? t.userShifts : t.userShift ? [t.userShift] : [];
    // BB-168: `userShift` is the shift the punch matches. Driver/Aide days keep their regular shift first.
    const isDA = String(t.punchType || "").startsWith("DRIVER_AIDE");
    const us = (!isDA && t.userShift?.shift?.startTime ? t.userShift : null)
      || list.find((x) => x?.shift?.shiftName?.toLowerCase().includes("regular")) || list.find((x) => x?.shift?.startTime) || null;
    const start = us?.customStartTime || us?.shift?.startTime;
    const end   = us?.customEndTime   || us?.shift?.endTime;
    // BB-121: the shift's own zone (e.g. Manila shifts in an LA company) + overnight flag, when the server sends them
    if (t.id && start && end) map[t.id] = { start, end, tz: us?.shift?.timeZone || null, crossesMidnight: !!us?.shift?.crossesMidnight };
  });
  return map;
}

export {
  STATUS_CONFIG,
  ROW_TYPE_CONFIG,
  EXCLUDE_REASONS,
  TAG_TOOLTIPS,
  SEGMENT_LABELS,
  SEGMENT_ORDER,
  PUNCH_TYPE_LABELS,
  formatDate,
  isRecordFlagged,
  InfoTooltip,
  formatDateTime,
  toCompanyTzInput,
  fromCompanyTzInput,
  fmtShiftTime,
  shiftWindowFor,
  buildCutoffReport,
  enumeratePeriodDays,
  dateOnlyToLabel,
  resolveLeavePayStatus,
  NO_SHIFT_TOOLTIP,
  SHOW_LEFT_EARLY_TAG,
  SHOW_TOO_EARLY_TAG,
  SHOW_AUTO_CLOCKOUT_TAG,
  collectBulkApprovable,
};

// ─────────────────────────────────────────────────────────────────────────────
// DATA + ACTIONS HOOK
// ─────────────────────────────────────────────────────────────────────────────
// BB-121 item 11: `lightRefresh` (Calendar) — after an action reload only /approvals; /timelogs (shift map +
// unsynced punches) doesn't change on an approval, so the last copy is reused. The List keeps the full reload.
export function useCutoffReview(cutoffId, { lightRefresh = false } = {}) {
  const { token } = useAuthStore();
  const rawLogsRef = useRef(null); // last GET /timelogs answer (data array), reused by a light refresh
  const router = useRouter();

  // BB-141: face photos per punch (timeLogId). Reloaded with the page and after approve / reset.
  const facePhotos = useCutoffFacePhotos(cutoffId, token);
  const reloadFacePhotos = facePhotos.reload;

  // ── Server data ──
  const [cutoff,           setCutoff]           = useState(null);
  const [departments,      setDepartments]      = useState([]);
  const [employees,        setEmployees]        = useState([]); // processed employee objects
  const [isLoading,        setIsLoading]        = useState(true);
  const [syncing,          setSyncing]          = useState(false);
  const [companyTimezone,       setCompanyTimezone]       = useState("UTC");
  const [isBNC,                  setIsBNC]                  = useState(false);
  const [otBasis,                setOtBasis]                = useState(null);
  const [otBlocks,               setOTBlocks]               = useState([]);
  const [dailyOtThresholdHours,  setDailyOtThresholdHours]  = useState(8);
  const [cutoffOtThresholdHours, setCutoffOtThresholdHours] = useState(null);
  const [fixedHoursRows,         setFixedHoursRows]         = useState([]); // BB-089: GET /approvals `fixedHours`
  const [holidayLeave,           setHolidayLeave]           = useState([]); // BB-169: GET /approvals `holidayLeave`
  // BB-161: OT approval mode ({ enabled, mode: "pre"|"post" }) + the period's pending/approved OT requests
  const [otPreApproval,          setOtPreApproval]          = useState(null);
  const [otRequests,             setOtRequests]             = useState([]);
  const [otDecision,             setOtDecision]             = useState(null); // { request, action }
  // BB-051: read-only — once on, an auto-resolved conflict never surfaces here as a
  // pending hasLeaveConflict row (it comes back already approved/cancelled), so this
  // is purely informational, not a gate on the Honor Punch/Honor Leave buttons below.
  const [leaveConflictAutoRevert, setLeaveConflictAutoRevert] = useState(false);
  const [gracePeriodMinutes,      setGracePeriodMinutes]      = useState(null); // BB-121: Calendar legend
  const [earlyClockInGraceMinutes, setEarlyClockInGraceMinutes] = useState(null); // BB-121: Calendar "Early Regular?"
  const [earlyClockOutGraceMinutes, setEarlyClockOutGraceMinutes] = useState(null); // BB-121: Raw preview (early clock-out within N min = shift end)
  const [shiftByTimeLog, setShiftByTimeLog] = useState({}); // BB-121: Calendar Staff shift times (from /api/timelogs)

  // ── Local action state (optimistic UI) ──
  const [localStatus,         setLocalStatus]         = useState({}); // { [recId]: 'approved'|'excluded'|'resolved' }
  const [localApprovedTimes,  setLocalApprovedTimes]  = useState({}); // { [recId]: { timeIn, timeOut } } — snapped/edited times from PATCH response
  const [approvingIds,        setApprovingIds]        = useState(new Set()); // recIds with PATCH in flight — shows spinner in detail cell only
  const [localOTBlockStatus,  setLocalOTBlockStatus]  = useState({}); // { [blockId]: 'approved'|'excluded' }
  const [resetIds,            setResetIds]            = useState(new Set()); // recIds reset this session — overrides buildDetails "approved"
  const [localPunchType,      setLocalPunchType]      = useState({}); // { [recId]: 'TRAINING'|'REGULAR' } — optimistic punchType overrides
  const [refreshingOT,        setRefreshingOT]        = useState(false); // true while refreshOTBlocks fetch is in flight

  // BB-075: admin-assigned driver designation ({ [userId]: boolean }) — a stable value
  // fetched once per load, kept in a ref (not state) so refreshApprovals can read the
  // latest map without needing to be a Promise.all dependency or re-fetch it itself.
  const driverMapRef = useRef({});

  // ── Modals ──
  const [editModal,       setEditModal]       = useState(null); // { rec }
  const [editedClockIn,   setEditedClockIn]   = useState("");
  const [editedClockOut,  setEditedClockOut]  = useState("");
  const [editNotes,       setEditNotes]       = useState("");
  const [excludeModal,    setExcludeModal]    = useState(null); // { recId }
  const [rawConfirm,      setRawConfirm]      = useState(null); // BB-104: { recId, … } single or { empId, total, unscheduled } bulk
  const [finalizeModal,   setFinalizeModal]   = useState(false);
  const [shiftPickerModal,setShiftPickerModal]= useState(null); // { recId, shifts, usedShiftIds }
  const [usedShifts,      setUsedShifts]      = useState({});   // { [recId]: shiftId } — tracks which shift was used per approval
  const [isSaving,        setIsSaving]        = useState(false);
  const [excludeReason,   setExcludeReason]   = useState("");
  const [excludeNote,     setExcludeNote]     = useState("");
  const [fixedHoursModal, setFixedHoursModal] = useState(null); // BB-089: fixedHours row being edited
  const [fixedHoursInput, setFixedHoursInput] = useState("");
  const [fixedHoursNotes, setFixedHoursNotes] = useState("");
  const [trainingDayModal,  setTrainingDayModal]  = useState(false); // BB-095: whole-day Training dialog
  const [trainingDayDate,   setTrainingDayDate]   = useState("");
  const [trainingDaySaving, setTrainingDaySaving] = useState(null);  // "TRAINING" | "REGULAR" while in flight
  const [openEmpId,         setOpenEmpId]         = useState(null);  // BB-096: only one employee card open at a time

  // ── Filters ──
  const [activeTab,    setActiveTab]    = useState("all");
  const [search,       setSearch]       = useState("");
  const [chips, setChips] = useState([
    { id: "late",       label: "Late Arrivals",  icon: Clock,          active: false },
    { id: "unscheduled",label: "No Schedule",    icon: CalendarX,      active: false },
    { id: "ot",         label: "Has OT",         icon: Zap,            active: false },
    { id: "conflict",   label: "Conflicts",      icon: GitMerge,       active: false },
    { id: "leave",      label: "Has Leave",      icon: CalendarCheck,  active: false },
    { id: "training",   label: "Training",       icon: GraduationCap,  active: false },
  ]);

  // ─────────────────────────────────────────────────────────────────────
  // FETCH
  // ─────────────────────────────────────────────────────────────────────
  const fetchData = useCallback(async () => {
    if (!token || !cutoffId) return;
    try {
      setIsLoading(true);
      const [cutoffRes, deptRes, approvalsRes, settingsRes, employeesRes] = await Promise.all([
        fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/cutoff-periods/${cutoffId}`,         { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/departments`,                         { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/cutoff-periods/${cutoffId}/approvals`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/company-settings/`,                   { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/employee?all=1`,                      { headers: { Authorization: `Bearer ${token}` } }),
      ]);

      const [cutoffData, deptData, approvalsData, settingsData, employeesData] = await Promise.all([
        cutoffRes.ok    ? cutoffRes.json()    : { data: null },
        deptRes.ok      ? deptRes.json()      : { data: [] },
        approvalsRes.ok ? approvalsRes.json() : { data: [] },
        settingsRes.ok  ? settingsRes.json()  : { data: {} },
        employeesRes.ok ? employeesRes.json() : { data: [] },
      ]);

      // BB-075: build the stable driver-designation map from admin-assigned
      // employmentDetail.isDriver (same field/source the Employees list page reads),
      // instead of inferring it from this period's punch segmentType.
      const driverMap = {};
      (employeesData.data || []).forEach((e) => {
        if (e?.id) driverMap[e.id] = e.employmentDetail?.isDriver === true;
      });
      driverMapRef.current = driverMap;

      setCutoff(cutoffData.data);
      setDepartments(deptData.data || []);
      // Resolve timezone and isBNC as local constants — both are used synchronously
      // inside buildDetails during this same fetch cycle. Reading state here would give
      // stale values since setCompanyTimezone / setIsBNC are async.
      const tz =
        approvalsData.companyTimezone ||
        settingsData.data?.timezone ||
        settingsData.data?.companyTimezone ||
        "UTC";
      // isBNC: prefer company-settings (authoritative); fall back to approvals envelope
      const isBNCLocal = settingsData.data?.isBNC === true || approvalsData.isBNC === true;
      setCompanyTimezone(tz);
      setIsBNC(isBNCLocal);
      setLeaveConflictAutoRevert(settingsData.data?.leaveConflictAutoRevert === true);
      // BB-121: the grace the approval will really apply (0 = off) comes with /approvals (graceRules);
      // the company settings are the fallback for an older server.
      setGracePeriodMinutes(approvalsData.graceRules?.lateGraceMinutes ?? settingsData.data?.gracePeriodMinutes ?? null);
      setEarlyClockInGraceMinutes(settingsData.data?.earlyClockInGraceMinutes ?? null);
      setEarlyClockOutGraceMinutes(approvalsData.graceRules?.earlyOutGraceMinutes ?? settingsData.data?.earlyClockOutGraceMinutes ?? null);
      setOtBasis(approvalsData.otBasis || null);
      setOTBlocks(approvalsData.otBlocks || []);
      setOtPreApproval(approvalsData.otPreApproval || null); // BB-161
      setOtRequests(approvalsData.otRequests || []);
      setFixedHoursRows(approvalsData.fixedHours || []);
      setHolidayLeave(approvalsData.holidayLeave || []); // BB-169
      setDailyOtThresholdHours(approvalsData.dailyOtThresholdHours ?? 8);
      setCutoffOtThresholdHours(approvalsData.cutoffOtThresholdHours ?? null);

      // Fetch raw punch logs for the full period — surfaces records not yet synced into cutoff approvals
      const ps     = cutoffData.data?.periodStart;
      const pe     = cutoffData.data?.periodEnd;
      const deptId = cutoffData.data?.departmentId;
      let rawLogsData = { data: [] };
      if (ps && pe) {
        const rlParams = new URLSearchParams({ from: ps, to: pe, limit: "10000" });
        if (deptId) rlParams.set("departmentId", deptId);
        const rlRes = await fetch(
          `${process.env.NEXT_PUBLIC_API_URL}/api/timelogs?${rlParams}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (rlRes.ok) { rawLogsData = await rlRes.json(); rawLogsRef.current = rawLogsData.data || []; }
      }

      setShiftByTimeLog(buildShiftMap(rawLogsData.data));

      // Transform approvals into employee-grouped records
      const empMap = {};
      const COLORS = ["#f97316","#8b5cf6","#2563eb","#ec4899","#0891b2","#16a34a","#7c3aed","#0d9488","#db2777","#b45309","#be185d","#0369a1","#ca8a04"];
      let colorIdx = 0;

      // Process punch approval records
      (approvalsData.data || []).forEach((approval) => {
        const user   = approval.timeLog?.user;
        const userId = user?.id;
        if (!userId) return;

        if (!empMap[userId]) {
          const initials = ((user.profile?.firstName?.[0] || "") + (user.profile?.lastName?.[0] || "") || user.username?.[0] || "?").toUpperCase();
          empMap[userId] = {
            id:        userId,
            name:      `${user.profile?.firstName || ""} ${user.profile?.lastName || user.username || ""}`.trim(),
            email:     user.email,
            employeeCode: user.employeeId || null, // BB-121: search by employee ID (needs employeeId in /approvals)
            initials,
            color:     COLORS[colorIdx++ % COLORS.length],
            records:   [],
            hasOT:     false,
            hasBulkRaw: false,
            hasBulkSchedule: false,
            isDriver:  driverMap[userId] === true,
          };
        }

        const emp     = empMap[userId];
        const details = buildDetails(approval, tz, isBNCLocal, approvalsData.otBasis);
        emp.records.push(details);
        if (details.hasOT) emp.hasOT = true;
        if (!["conflict", "unscheduled"].includes(details.type)) {
          if (details.actions?.some((a) => ["approve", "approve-schedule", "approve-raw"].includes(a))) {
            emp.hasBulkRaw = true;
          }
          // Schedule-mode bulk approve is DayCare-only — BNC's schedule-eligible records
          // (regular, non-segment punches) require a manual shift picker per row (no single
          // unambiguous matched shift), so there's nothing safely bulkable for them here.
          if (!isBNCLocal && details.actions?.includes("approve-schedule")) {
            emp.hasBulkSchedule = true;
          }
        }
      });

      // ✅ Process standalone leave rows (approved leaves with no punch on same day)
      (approvalsData.leaves || []).forEach((leaveRow) => {
        const user   = leaveRow.user;
        const userId = user?.id;
        if (!userId) return;

        if (!empMap[userId]) {
          const initials = ((user.profile?.firstName?.[0] || "") + (user.profile?.lastName?.[0] || "") || user.username?.[0] || "?").toUpperCase();
          empMap[userId] = {
            id:        userId,
            name:      `${user.profile?.firstName || ""} ${user.profile?.lastName || user.username || ""}`.trim(),
            email:     user.email,
            employeeCode: user.employeeId || null, // BB-121: search by employee ID (needs employeeId in /approvals)
            initials,
            color:     COLORS[colorIdx++ % COLORS.length],
            records:   [],
            hasOT:     false,
            hasBulkRaw: false,
            hasBulkSchedule: false,
            isDriver:  driverMap[userId] === true,
          };
        }

        const leaveScheduledHours = leaveRow.hours ?? 8;
        const leavePayableHours   = leaveRow.payableHours ?? leaveScheduledHours;
        const leavePayStatus      = resolveLeavePayStatus(leavePayableHours, leaveScheduledHours);
        const leavePayTag =
          leavePayStatus === "unpaid"  ? { cls: "unpaidLeave",  label: "Unpaid" } :
          leavePayStatus === "partial" ? { cls: "partialLeave", label: "Partially Paid" } :
                                          { cls: "paidLeave",    label: "Paid" };

        empMap[userId].records.push({
          id:           leaveRow.id,
          timeLogId:    null,
          segmentType:  null,
          date:         dateOnlyToLabel(leaveRow.leaveDate, tz),
          type:         "leave",
          detail:       `${escapeHtml(leaveRow.leave.leaveType)} — <strong>Approved</strong>${leaveRow.partOfDay ? ` · ${escapeHtml(partOfDayShort(leaveRow.partOfDay))}` : ""}`,
          partOfDay:    leaveRow.partOfDay || null, // BB-168: covers only the time not worked
          tags:         [leavePayTag],
          actions:      ["pre-approved"],
          hours:        leaveScheduledHours,
          payableHours: leavePayableHours,
          payStatus:    leavePayStatus,
          leaveInfo: leaveInfoOf(leaveRow),
          scheduledHours: 0,
          scheduleInfo: null,
          hasOT:        false,
          timeIn:       "—",
          timeOut:      "—",
          localStatus:  null,
          pendingLeave: null,
        });
      });

      // BB-089: fixed-hours (SV) employees get a card even with no punches or leaves
      (approvalsData.fixedHours || []).forEach((fh) => {
        const user   = fh.user;
        const userId = fh.userId || user?.id;
        if (!userId || empMap[userId]) return;
        const initials = ((user?.profile?.firstName?.[0] || "") + (user?.profile?.lastName?.[0] || "") || user?.username?.[0] || "?").toUpperCase();
        empMap[userId] = {
          id:       userId,
          name:     `${user?.profile?.firstName || ""} ${user?.profile?.lastName || user?.username || ""}`.trim(),
          email:    user?.email || "",
          employeeCode: user?.employeeId || null,
          initials,
          color:    COLORS[colorIdx++ % COLORS.length],
          records:  [],
          hasOT:    false,
          hasBulkRaw: false,
          hasBulkSchedule: false,
          isDriver: driverMapRef.current[userId] === true,
        };
      });

      // Identify timelog IDs already represented by an approval record
      const syncedTimeLogIds = new Set(
        (approvalsData.data || []).map((a) => a.timeLog?.id).filter(Boolean)
      );

      // Add unsynced punch records — exist in raw punch logs but not yet in this cutoff
      (rawLogsData.data || []).forEach((rawLog) => {
        if (syncedTimeLogIds.has(rawLog.id)) return;
        const userId = rawLog.userId;
        if (!userId) return;

        if (!empMap[userId]) {
          const nameStr  = rawLog.employeeName || rawLog.email || "Unknown";
          const parts    = nameStr.trim().split(/\s+/);
          const initials = ((parts[0]?.[0] || "") + (parts[parts.length - 1]?.[0] || "")).toUpperCase() || "?";
          empMap[userId] = {
            id:       userId,
            name:     nameStr,
            email:    rawLog.email || "",
            initials,
            color:    COLORS[colorIdx++ % COLORS.length],
            records:  [],
            hasOT:    false,
            hasBulkRaw: false,
            hasBulkSchedule: false,
          };
        }

        empMap[userId].records.push(buildUnsyncedRecord(rawLog, tz));
      });

      setEmployees(Object.values(empMap).map((emp) => ({
        ...emp,
        records: groupRecordsByDate(emp.records, ps, pe, tz, holidayLeaveByIso(approvalsData.holidayLeave, emp.id)),
      })));
      reloadFacePhotos(); // BB-141: not awaited; the rows show icons once it lands
    } catch (err) {
      console.error("CutoffReview fetchData:", err);
      toast.error("Failed to load review data");
    } finally {
      setIsLoading(false);
    }
  }, [token, cutoffId, reloadFacePhotos]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Re-fetch only the approvals envelope to get updated otBlocks after a punch approval.
  // Does not trigger the full loading skeleton — OT block rows update silently.
  const refreshOTBlocks = useCallback(async () => {
    if (!token || !cutoffId) return;
    setRefreshingOT(true);
    try {
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/api/cutoff-periods/${cutoffId}/approvals`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!res.ok) return;
      const data = await res.json();
      setOTBlocks(data.otBlocks || []);
      setOtPreApproval(data.otPreApproval || null); // BB-161
      setOtRequests(data.otRequests || []);
      setDailyOtThresholdHours(data.dailyOtThresholdHours ?? 8);
      setCutoffOtThresholdHours(data.cutoffOtThresholdHours ?? null);
    } catch {
      // silent — blocks will refresh on next full reload
    } finally {
      setRefreshingOT(false);
    }
  }, [token, cutoffId]);

  // Re-fetch GET /approvals and rebuild employees so the skeleton resolves to enriched
  // hours from enrichApprovals (approvedClockOut − approvedClockIn) rather than stale
  // values from the initial load. The PATCH response returns a raw approval record —
  // enriched hours only exist after enrichApprovals runs on GET.
  // Keeps approvingIds[recId] active until the GET completes so both the hours skeleton
  // and the actions skeleton hold until the correct data lands.
  // recId: one id or a list (the Calendar's combined reload); each one's optimistic state is cleared after.
  // opts.timelogs: false = reuse the last /timelogs answer (default: !lightRefresh, or true with no copy yet).
  const refreshApprovals = useCallback(async (recId, opts = {}) => {
    if (!token || !cutoffId) return;
    const ids = Array.isArray(recId) ? recId : recId ? [recId] : [];
    const withTimelogs = (opts.timelogs ?? !lightRefresh) || !rawLogsRef.current;
    try {
      const ps     = cutoff?.periodStart;
      const pe     = cutoff?.periodEnd;
      const deptId = cutoff?.departmentId;

      const rlParams = new URLSearchParams({ from: ps || "", to: pe || "", limit: "10000" });
      if (deptId) rlParams.set("departmentId", deptId);

      const [approvalsRes, rawLogsRes] = await Promise.all([
        fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/cutoff-periods/${cutoffId}/approvals`,
          { headers: { Authorization: `Bearer ${token}` } }),
        ps && pe && withTimelogs
          ? fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/timelogs?${rlParams}`,
              { headers: { Authorization: `Bearer ${token}` } })
          : Promise.resolve({ ok: false, reused: true }),
      ]);

      if (!approvalsRes.ok) return;
      const approvalsData = await approvalsRes.json();
      let rawLogsData;
      if (rawLogsRes.ok) {
        rawLogsData = await rawLogsRes.json();
        rawLogsRef.current = rawLogsData.data || [];
        setShiftByTimeLog(buildShiftMap(rawLogsData.data));
      } else {
        rawLogsData = { data: rawLogsRef.current || [] }; // light refresh, or the timelogs call failed
      }

      setOTBlocks(approvalsData.otBlocks || []);
      setOtPreApproval(approvalsData.otPreApproval || null); // BB-161
      setOtRequests(approvalsData.otRequests || []);
      setFixedHoursRows(approvalsData.fixedHours || []);
      setHolidayLeave(approvalsData.holidayLeave || []); // BB-169
      setDailyOtThresholdHours(approvalsData.dailyOtThresholdHours ?? 8);
      setCutoffOtThresholdHours(approvalsData.cutoffOtThresholdHours ?? null);

      const empMap = {};
      const COLORS = ["#f97316","#8b5cf6","#2563eb","#ec4899","#0891b2","#16a34a","#7c3aed","#0d9488","#db2777","#b45309","#be185d","#0369a1","#ca8a04"];
      let colorIdx = 0;

      (approvalsData.data || []).forEach((approval) => {
        const user   = approval.timeLog?.user;
        const userId = user?.id;
        if (!userId) return;
        if (!empMap[userId]) {
          const initials = ((user.profile?.firstName?.[0] || "") + (user.profile?.lastName?.[0] || "") || user.username?.[0] || "?").toUpperCase();
          empMap[userId] = {
            id:       userId,
            name:     `${user.profile?.firstName || ""} ${user.profile?.lastName || user.username || ""}`.trim(),
            email:    user.email,
            initials,
            color:    COLORS[colorIdx++ % COLORS.length],
            records:  [],
            hasOT:    false,
            hasBulkRaw: false,
            hasBulkSchedule: false,
            isDriver: driverMapRef.current[userId] === true,
          };
        }
        const emp     = empMap[userId];
        const details = buildDetails(approval, companyTimezone, isBNC, approvalsData.otBasis);
        emp.records.push(details);
        if (details.hasOT) emp.hasOT = true;
        if (!["conflict", "unscheduled"].includes(details.type)) {
          if (details.actions?.some((a) => ["approve", "approve-schedule", "approve-raw"].includes(a))) emp.hasBulkRaw = true;
          if (!isBNC && details.actions?.includes("approve-schedule")) emp.hasBulkSchedule = true;
        }
      });

      (approvalsData.leaves || []).forEach((leaveRow) => {
        const user   = leaveRow.user;
        const userId = user?.id;
        if (!userId) return;
        if (!empMap[userId]) {
          const initials = ((user.profile?.firstName?.[0] || "") + (user.profile?.lastName?.[0] || "") || user.username?.[0] || "?").toUpperCase();
          empMap[userId] = {
            id:       userId,
            name:     `${user.profile?.firstName || ""} ${user.profile?.lastName || user.username || ""}`.trim(),
            email:    user.email,
            initials,
            color:    COLORS[colorIdx++ % COLORS.length],
            records:  [],
            hasOT:    false,
            hasBulkRaw: false,
            hasBulkSchedule: false,
            isDriver: driverMapRef.current[userId] === true,
          };
        }
        const leaveScheduledHours = leaveRow.hours ?? 8;
        const leavePayableHours   = leaveRow.payableHours ?? leaveScheduledHours;
        const leavePayStatus      = resolveLeavePayStatus(leavePayableHours, leaveScheduledHours);
        const leavePayTag =
          leavePayStatus === "unpaid"  ? { cls: "unpaidLeave",  label: "Unpaid" } :
          leavePayStatus === "partial" ? { cls: "partialLeave", label: "Partially Paid" } :
                                          { cls: "paidLeave",    label: "Paid" };

        empMap[userId].records.push({
          id:             leaveRow.id,
          timeLogId:      null,
          segmentType:    null,
          date:           dateOnlyToLabel(leaveRow.leaveDate, companyTimezone),
          type:           "leave",
          detail:         `${escapeHtml(leaveRow.leave.leaveType)} — <strong>Approved</strong>${leaveRow.partOfDay ? ` · ${escapeHtml(partOfDayShort(leaveRow.partOfDay))}` : ""}`,
          partOfDay:      leaveRow.partOfDay || null, // BB-168
          tags:           [leavePayTag],
          actions:        ["pre-approved"],
          hours:          leaveScheduledHours,
          payableHours:   leavePayableHours,
          payStatus:      leavePayStatus,
          leaveInfo: leaveInfoOf(leaveRow),
          scheduledHours: 0,
          scheduleInfo:   null,
          hasOT:          false,
          timeIn:         "—",
          timeOut:        "—",
          localStatus:    null,
          pendingLeave:   null,
        });
      });

      // BB-089: fixed-hours (SV) employees get a card even with no punches or leaves
      (approvalsData.fixedHours || []).forEach((fh) => {
        const user   = fh.user;
        const userId = fh.userId || user?.id;
        if (!userId || empMap[userId]) return;
        const initials = ((user?.profile?.firstName?.[0] || "") + (user?.profile?.lastName?.[0] || "") || user?.username?.[0] || "?").toUpperCase();
        empMap[userId] = {
          id:       userId,
          name:     `${user?.profile?.firstName || ""} ${user?.profile?.lastName || user?.username || ""}`.trim(),
          email:    user?.email || "",
          employeeCode: user?.employeeId || null,
          initials,
          color:    COLORS[colorIdx++ % COLORS.length],
          records:  [],
          hasOT:    false,
          hasBulkRaw: false,
          hasBulkSchedule: false,
          isDriver: driverMapRef.current[userId] === true,
        };
      });

      const syncedTimeLogIds = new Set((approvalsData.data || []).map((a) => a.timeLog?.id).filter(Boolean));
      (rawLogsData.data || []).forEach((rawLog) => {
        if (syncedTimeLogIds.has(rawLog.id)) return;
        const userId = rawLog.userId;
        if (!userId) return;
        if (!empMap[userId]) {
          const nameStr  = rawLog.employeeName || rawLog.email || "Unknown";
          const parts    = nameStr.trim().split(/\s+/);
          const initials = ((parts[0]?.[0] || "") + (parts[parts.length - 1]?.[0] || "")).toUpperCase() || "?";
          empMap[userId] = {
            id:       userId,
            name:     nameStr,
            email:    rawLog.email || "",
            initials,
            color:    COLORS[colorIdx++ % COLORS.length],
            records:  [],
            hasOT:    false,
            hasBulkRaw: false,
            hasBulkSchedule: false,
          };
        }
        empMap[userId].records.push(buildUnsyncedRecord(rawLog, companyTimezone));
      });

      setEmployees(Object.values(empMap).map((emp) => ({
        ...emp,
        records: groupRecordsByDate(emp.records, ps, pe, companyTimezone, holidayLeaveByIso(approvalsData.holidayLeave, emp.id)),
      })));

      // Server data is now authoritative — clear optimistic overrides for these records
      const drop = (s) => { const n = { ...s }; ids.forEach((id) => delete n[id]); return n; };
      setLocalStatus(drop);
      setLocalApprovedTimes(drop);
      setResetIds((s) => { const n = new Set(s); ids.forEach((id) => n.delete(id)); return n; });
      reloadFacePhotos(); // BB-141: approved → photo hidden, reset to pending → viewable again
    } catch {
      // silent — stale data stays; resolves on next full reload
    } finally {
      setApprovingIds((s) => { const n = new Set(s); ids.forEach((id) => n.delete(id)); return n; });
    }
  }, [token, cutoffId, companyTimezone, isBNC, cutoff, reloadFacePhotos, lightRefresh]);

  // ─────────────────────────────────────────────────────────────────────
  // SYNC — picks up new employees / punch records added after cutoff creation
  // ─────────────────────────────────────────────────────────────────────
  const doSync = useCallback(async () => {
    if (!token || !cutoffId || syncing) return;
    setSyncing(true);
    try {
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/api/cutoff-periods/${cutoffId}/sync`,
        { method: "POST", headers: { Authorization: `Bearer ${token}` } }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Sync failed");

      if (data.data?.created > 0) {
        toast.success(`Synced — ${data.data.created} new record(s) added`);
        await fetchData(); // refresh the full list
      } else {
        toast.info("Already up to date — no new records found");
      }
    } catch (err) {
      toast.error(err.message || "Sync failed");
    } finally {
      setSyncing(false);
    }
  }, [token, cutoffId, syncing, fetchData]);

  // ─────────────────────────────────────────────────────────────────────
  // BUILD RECORD DETAILS FROM API APPROVAL OBJECT
  // ─────────────────────────────────────────────────────────────────────
  function buildDetails(approval, tz, isBNC, otBasis) {
    const tl       = approval.timeLog || {};
    const schedule = approval.schedule;
    const calc     = approval.calculatedData || {};
    const payroll  = approval.payrollSummary || {};
    const date     = tl.timeIn ? new Date(tl.timeIn).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz }) : "—";

    const isSegment     = approval.segmentType !== null;
    const isLate        = calc.lateMinutes > 0 && calc.lateStatus === "beyond_grace";
    const withinGrace   = calc.lateMinutes > 0 && calc.lateStatus === "within_grace";
    const leftEarly     = calc.earlyMinutes > 0;
    const hasOT         = calc.hasApprovedOT || false;
    const isUnscheduled = !schedule;
    const isConflict    = approval.hasLeaveConflict || false;

    // Determine type
    let type = "punch";
    if (isConflict)      type = "conflict";
    else if (isUnscheduled) type = "unscheduled";

    // Build detail HTML — for driver/aide segments, show status-aware times:
    // pending/excluded → segmentStart/segmentEnd (each segment has its own window; raw punch
    //   is identical across all 3 segments so it's shown once in the day header instead).
    // approved → approvedClockIn/approvedClockOut (cleaned times set by the server on approval).
    // segmentStart/segmentEnd are also stored as segmentWindow for the reference strip.
    let inTime, outTime;
    if (approval.segmentType !== null) {
      if (approval.status === "approved") {
        inTime  = approval.approvedClockIn  ? formatDateTime(approval.approvedClockIn,  tz) : "—";
        outTime = approval.approvedClockOut ? formatDateTime(approval.approvedClockOut, tz) : "—";
      } else {
        // pending / excluded — show the segment window (unique per segment)
        inTime  = approval.segmentStart ? formatDateTime(approval.segmentStart, tz) : "—";
        outTime = approval.segmentEnd   ? formatDateTime(approval.segmentEnd,   tz) : "—";
      }
    } else {
      inTime  = tl.timeIn  ? formatDateTime(tl.timeIn,  tz) : "—";
      outTime = tl.timeOut ? formatDateTime(tl.timeOut, tz) : "Not clocked out";
    }
    let detail = `<strong>In: ${inTime}</strong> &rarr; <strong>Out: ${outTime}</strong>`;
    if (isConflict && approval.leaveRecord) {
      detail = `<strong>Punch:</strong> ${inTime} &rarr; ${outTime} &nbsp;|&nbsp; <strong>Leave:</strong> ${escapeHtml(approval.leaveRecord.leaveType)} (${approval.leaveRecord.status === "reverted" ? "Reverted" : "Approved"})`;
    }
    // BB-168: the leave covers only the time not worked — no conflict; the punch says what the leave takes
    const partLeave = !isConflict && approval.leaveRecord?.partOfDay
      ? { type: approval.leaveRecord.leaveType || "Leave", ...approval.leaveRecord.partOfDay }
      : null;
    if (partLeave) {
      detail += ` &nbsp;|&nbsp; <strong>Leave:</strong> ${escapeHtml(partLeave.type)} · ${escapeHtml(partOfDayShort(partLeave))}`;
    }

    // Tags
    // Resolve shift window for tag tooltips — available here before scheduleInfo block below
    const schedShiftStart = schedule?.shift?.startTime || schedule?.startTime || null;
    const schedShiftEnd   = schedule?.shift?.endTime   || schedule?.endTime   || null;
    const shiftStartStr   = schedShiftStart ? fmtShiftTime(schedShiftStart) : null;
    const shiftEndStr     = schedShiftEnd   ? fmtShiftTime(schedShiftEnd)   : null;
    const scheduledHrs    = schedule?.scheduledHours || null;

    // BB-168: on a shift with approved leave, the late / early minutes are the leave's: one grey tag, no grace
    const shiftList = approval.availableShifts || [];
    const onLeave = isSegment
      ? approval.segmentOnLeave || null
      : (shiftList.length === 1 ? shiftList[0] : shownShiftOf({ ...approval, localStatus: approval.status === "pending" ? null : approval.status }))?.onLeave || null;
    const scheduleBlocked = schedulePick(approval).blocked;

    const tags = [];
    if (SHOW_TOO_EARLY_TAG && tl.isTooEarlyPunch) tags.push({ cls: "tooEarly", label: "Too Early" });
    if (onLeave && !tl.isApproved && (calc.lateMinutes > 0 || leftEarly)) {
      tags.push({ cls: "autoDone", label: "Covered by leave", tooltip: "Approved leave covers the part of this shift that wasn't worked." });
    }
    if (isLate && !onLeave && !tl.isApproved)      tags.push({ cls: "late", label: `${calc.lateMinutes}min late` });
    if (withinGrace && !onLeave) tags.push({ cls: "snap", label: "Within grace — snaps to schedule" });
    if (SHOW_LEFT_EARLY_TAG && leftEarly && !onLeave && !tl.isApproved) {
      const earlyHours = (calc.earlyMinutes / 60).toFixed(1);
      const lines = [`Left ${earlyHours}h (${calc.earlyMinutes} min) before the scheduled shift end.`];
      if (shiftStartStr && shiftEndStr) {
        lines.push(`Scheduled: ${shiftStartStr} – ${shiftEndStr}${scheduledHrs ? ` (${scheduledHrs}h)` : ""}.`);
      } else if (shiftEndStr) {
        lines.push(`Scheduled end: ${shiftEndStr}.`);
      }
      lines.push(`Actual clock-out: ${outTime}.`);
      lines.push("Computed server-side from (scheduled end − actual clock-out).");
      tags.push({ cls: "flag", label: `Left ${calc.earlyMinutes}min early`, tooltip: lines.join(" ") });
    }
    // OT tag — DayCare only (BNC rawOtMinutes is always null by server design).
    // Daily companies (e.g. BizSolutions) get their OT from the daily OT block row instead,
    // so the punch tag is hidden there to avoid two different OT numbers on one day.
    if (!isBNC && hasOT && otBasis !== "daily") tags.push({ cls: "ot", label: `+${calc.overtimeHours}h OT` });
    if (calc.willSnapIn && !onLeave)  tags.push({ cls: "snap", label: "Clock-in will snap" });
    if (calc.willSnapOut && !onLeave) tags.push({ cls: "snap", label: "Clock-out will snap" });
    // BB-121 item 9: the system closed the punch, so the early minutes aren't time they walked away.
    // Amber while pending, grey once approved (kept so it's still visible when reviewing later).
    if (SHOW_AUTO_CLOCKOUT_TAG && tl.autoClockOut) {
      tags.push({
        cls: tl.isApproved ? "autoDone" : "autoPending",
        label: calc.earlyMinutes > 0 ? `Auto clock-out · ${calc.earlyMinutes}m before the shift ended` : "Auto clock-out",
        tooltip: "Didn't clock out: the system closed the punch. Raw pays only to that time; use Schedule or Edit if they worked to the end.",
      });
    }
    if (approval.isDuplicate && !tl.isApproved) tags.push({ cls: "flag", label: "Possible duplicate" });

    // Actions — both BNC and DayCare use the four-button model.
    // BNC segments skip the shift picker (segment times are authoritative).
    // DayCare (segments and regular punches) also skip the picker — schedule is already known.
    const actions = [];
    if (isConflict) {
      actions.push("honor-punch", "honor-leave");
    } else if (isBNC && isSegment) {
      actions.push("approve-raw", "edit", "exclude");
    } else if (isBNC) {
      actions.push("approve-schedule", "approve-raw", "edit", "exclude");
    } else if (isSegment) {
      // DayCare driver/aide segments — four-button model
      actions.push("approve-schedule", "approve-raw", "edit", "exclude");
    } else {
      // DayCare regular punch — same four-button model; no OT button (handled server-side)
      actions.push("approve-schedule", "approve-raw", "edit", "exclude");
      // Training designation toggle — only for REGULAR/TRAINING punchTypes (not DRIVER_AIDE etc.)
      const pt = tl.punchType || "REGULAR";
      if (pt === "REGULAR" || pt === "TRAINING") actions.push("toggle-training");
    }

    // BB-089: fixed-hours (SV) punches on a scheduled day are covered by the flat hours —
    // excluded server-side and never actionable. Off-day punches (rework) are pending
    // like any other punch and paid as OT on top of the flat hours if approved.
    const isOffDay     = approval.isFixedHoursEmployee === true && approval.isOffDay === true;
    const isFixedHours = approval.isFixedHoursEmployee === true && !isOffDay;
    if (isFixedHours) actions.length = 0;
    if (isOffDay) tags.push({ cls: "ot", label: "Off-day · OT", tooltip: "Fixed-hours employee working a day off. Paid as OT on top of the fixed hours if approved." });

    const payableHours = payroll.payableRegularHours || calc.payableHours || 0;
    const totalPayable = payroll.totalPayableHours   || payableHours;

    const scheduleInfo = schedule
      ? {
          scheduledHours: schedule.scheduledHours || 0,
          shiftStart: schedule.shift?.startTime || schedule.startTime || null,
          shiftEnd:   schedule.shift?.endTime   || schedule.endTime   || null,
        }
      : null;

    // Extract no_schedule remark from TimeLog.remarks JSON array
    const remarks = Array.isArray(tl.remarks) ? tl.remarks : [];
    const noScheduleRemark = remarks.find((r) => r.type === "no_schedule") || null;

    return {
      id:              approval.id,
      timeLogId:       tl.id,
      partLeave, // BB-168
      segmentOnLeave: approval.segmentOnLeave || null, // BB-168: Driver/Aide segment with approved leave on it
      scheduleBlocked, // BB-168: nothing left for Scheduled to pay (the leave pays it all)
      // BB-161: who and which company day, to find the day's OT request (pre-approval rule)
      userId:          approval.userId || tl.userId || tl.user?.id || null,
      dateKey:         tl.timeIn ? new Date(tl.timeIn).toLocaleDateString("en-CA", { timeZone: tz }) : null,
      pastShiftEnd:    Boolean(calc.willSnapOut) || Number(calc.overtimeHours) > 0,
      segmentType:     approval.segmentType ?? null,
      availableShifts: approval.availableShifts || [],
      // BB-121: the server sends availableShifts for every company now (punch date in each shift's own zone).
      // shiftsKnown = it was sent, so an empty list really means "no shift that day" (Scheduled is refused).
      shiftsKnown:     Array.isArray(approval.availableShifts),
      // How a decided day was approved ("schedule" | "raw" | "edit") and against which shift (multi-shift pick).
      // Older approvals have neither — the page then shows just "Approved".
      approvalMode:    approval.approvalMode || null,
      // The approval's note — for Edit, the reason given (shown on hover next to "Edit")
      approvalNotes:   approval.notes || null,
      approvedShift:   approval.approvedShift || null,
      // BB-121 (server 2026-12-14): the shift this punch most likely belongs to. A hint only —
      // Scheduled on a multi-shift day still goes through the picker. Null = show nothing.
      suggestedShift:  approval.suggestedShift || null,
      suggestedWindow: approval.suggestedShift ? shiftWindowFor(approval.suggestedShift, tl.timeIn, tz) : null,
      // BB-104: only B&C regular punches use the shift picker (DayCare and B&C segments don't)
      noShiftToPick:   isBNC && approval.segmentType == null && !(approval.availableShifts || []).length,
      // BB-104: regular punch with no schedule that day — Approve Raw asks first.
      // B&C: no shift to pick; DayCare: no scheduled shift on the approval.
      noSchedule:      approval.segmentType == null && (isBNC ? !(approval.availableShifts || []).length : !schedule),
      rawTimeIn:       tl.timeIn  || null,
      rawTimeOut:      tl.timeOut || null,
      originalTimeIn:  tl.originalTimeIn  || null,
      originalTimeOut: tl.originalTimeOut || null,
      date,
      type,
      detail,
      tags,
      actions,
      hours:          parseFloat(totalPayable) || 0,
      scheduledHours: schedule?.scheduledHours || 0,
      scheduleInfo,
      hasOT,
      timeIn:         inTime,
      timeOut:        outTime,
      segmentWindow:  approval.segmentType !== null && approval.segmentStart && approval.segmentEnd
        ? `${formatDateTime(approval.segmentStart, tz)} – ${formatDateTime(approval.segmentEnd, tz)}`
        : null,
      // BB-121: raw window bounds (ISO) — Calendar page computes minutes past the window
      segmentStartIso:   approval.segmentStart || null,
      segmentEndIso:     approval.segmentEnd   || null,
      // BB-121: the punch's lunch ({ start, end, auto, deductible }) — Calendar deducts it like the server (BB-092)
      lunchBreak:        tl.lunchBreak || null,
      // BB-121: the system closed the punch (employee never clocked out). Calendar flags it, pending or decided.
      autoClockOut:      !!tl.autoClockOut,
      // BB-121 (server 2026-11-27): unpaid lunch the server takes off on approval — same rule as the punch
      // summary (dept paid / auto deductible / punched / company minimum). Calendar previews use it as-is.
      lunchDeductionMinutes: tl.lunchDeductionMinutes != null ? Number(tl.lunchDeductionMinutes) : null,
      // Stored hours once approved (shown after approval instead of a preview)
      actualHours:       approval.actualHours != null ? Number(approval.actualHours) : null,
      // Paid times stored by the approval (Raw keeps the real punch; Schedule / Edit store the fitted times).
      // Use these for "what was paid" — never the punch's own timeIn/Out, which Raw and Driver/Aide approvals don't change.
      approvedClockIn:   approval.approvedClockIn  || null,
      approvedClockOut:  approval.approvedClockOut || null,
      // BB-121: server's clock-in lateness vs the company grace period (Calendar colours the time)
      lateMinutes:       Number(calc.lateMinutes) || 0,
      lateStatus:        calc.lateStatus || null, // "within_grace" | "beyond_grace" | null (on time / early)
      pendingLeave:      approval.pendingLeave || null,
      noScheduleRemark,
      punchType:   tl.punchType || "REGULAR",
      isFixedHours,
      isOffDay,
      localStatus: approval.status === "approved" ? "approved" : approval.status === "excluded" ? "excluded" : null,
    };
  }

  function buildUnsyncedRecord(rawLog, tz) {
    const date    = rawLog.timeIn ? new Date(rawLog.timeIn).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz }) : "—";
    const inTime  = rawLog.timeIn  ? formatDateTime(rawLog.timeIn,  tz) : "—";
    const outTime = rawLog.timeOut ? formatDateTime(rawLog.timeOut, tz) : "Not clocked out";
    return {
      id:               `unsynced-${rawLog.id}`,
      rawTimeLogId:     rawLog.id,
      segmentType:      null,
      date,
      type:             "unsynced",
      detail:           `<strong>In: ${inTime}</strong> &rarr; <strong>Out: ${outTime}</strong>`,
      tags:             [],
      actions:          [],
      hours:            0,
      scheduledHours:   0,
      scheduleInfo:     null,
      hasOT:            false,
      timeIn:           inTime,
      timeOut:          outTime,
      localStatus:      null,
      pendingLeave:     null,
      noScheduleRemark: null,
    };
  }

  // ─────────────────────────────────────────────────────────────────────
  // RECORD GROUPING — driver segments by date + regular multi-shift by date
  // ─────────────────────────────────────────────────────────────────────
  // BB-169: hlByIso = { "YYYY-MM-DD": grant } — that person's applied Holiday Leave days
  function groupRecordsByDate(records, periodStart, periodEnd, tz = "UTC", hlByIso = {}) {
    const PUNCHABLE = new Set(["punch", "unscheduled", "conflict", "approved", "excluded"]);

    // Count punchable records per date to know which dates need multi-shift grouping
    const punchCountPerDate = {};
    for (const rec of records) {
      if (rec.segmentType === null && PUNCHABLE.has(rec.type)) {
        punchCountPerDate[rec.date] = (punchCountPerDate[rec.date] || 0) + 1;
      }
    }

    // Build a date-label → [grouped items] map so we can enumerate days in order
    const byDate        = {};
    const driverGroupMap = {};
    const punchGroupMap  = {};

    const addToDate = (label, item) => {
      if (!byDate[label]) byDate[label] = [];
      byDate[label].push(item);
    };

    for (const rec of records) {
      if (rec.segmentType !== null) {
        const driverKey = `${rec.date}::${rec.timeLogId}`;
        if (!driverGroupMap[driverKey]) {
          const group = { id: `driver-group-${driverKey}`, type: "driver_group", date: rec.date, timeLogId: rec.timeLogId, segments: [], hours: 0 };
          driverGroupMap[driverKey] = group;
          addToDate(rec.date, group);
        }
        driverGroupMap[driverKey].segments.push(rec);
        driverGroupMap[driverKey].hours += rec.hours || 0;
      } else if (PUNCHABLE.has(rec.type) && punchCountPerDate[rec.date] > 1) {
        if (!punchGroupMap[rec.date]) {
          const group = { id: `punch-group-${rec.date}`, type: "punch_group", date: rec.date, punches: [], hours: 0 };
          punchGroupMap[rec.date] = group;
          addToDate(rec.date, group);
        }
        punchGroupMap[rec.date].punches.push(rec);
        punchGroupMap[rec.date].hours += rec.hours || 0;
      } else {
        addToDate(rec.date, rec);
      }
    }

    for (const group of Object.values(driverGroupMap)) {
      group.segments.sort((a, b) => (SEGMENT_ORDER[a.segmentType] ?? 99) - (SEGMENT_ORDER[b.segmentType] ?? 99));
    }

    // Enumerate every day in the period in chronological order.
    // Days with data → emit those records; days without → emit an absent placeholder.
    const allDays = enumeratePeriodDays(periodStart, periodEnd, tz);
    if (allDays.length === 0) {
      // No period bounds available — fall back to whatever order we built above
      return Object.values(byDate).flat();
    }

    const result = [];
    for (const { isoDate, label } of allDays) {
      // BB-169: a Holiday Leave day is never Absent. Its row is display-only, so it stays an
      // "absent"-type placeholder (every view already skips those when counting or approving)
      // carrying `holidayLeave`; with punches that day it sits above them.
      const hl = hlByIso[isoDate];
      if (hl) {
        const withPunch = (byDate[label] || []).some((it) => !["leave", "rest", "absent"].includes(it.type));
        result.push({ id: `hl-${isoDate}`, type: "absent", holidayLeave: hl, withPunch, date: label, hours: 0, actions: [], localStatus: null, tags: [] });
        if (byDate[label]) result.push(...byDate[label]);
      } else if (byDate[label]) {
        result.push(...byDate[label]);
      } else {
        result.push({ id: `absent-${isoDate}`, type: "absent", date: label, hours: 0, actions: [], localStatus: null, tags: [] });
      }
    }
    return result;
  }

  // ─────────────────────────────────────────────────────────────────────
  // DERIVED — MERGE LOCAL STATUS INTO EMPLOYEE RECORDS
  // ─────────────────────────────────────────────────────────────────────
  const mergedEmployees = useMemo(() => {
    // resetIds forces localStatus → null regardless of what buildDetails baked in,
    // allowing a just-reset record to show its action buttons again.
    const effectiveStatus = (id, baked) => resetIds.has(id) ? null : (localStatus[id] ?? baked);

    return employees.map((emp) => {
      const patchTimes = (rec) => {
        const t           = localApprovedTimes[rec.id];
        const isApproving = approvingIds.has(rec.id);
        const ptOverride  = localPunchType[rec.id];
        if (!t && !isApproving && !ptOverride) return rec;
        const newTimeIn  = t?.timeIn  ?? rec.timeIn;
        const newTimeOut = t?.timeOut ?? rec.timeOut;
        const newDetail  = t ? `<strong>In: ${escapeHtml(newTimeIn)}</strong> &rarr; <strong>Out: ${escapeHtml(newTimeOut)}</strong>` : rec.detail;
        return { ...rec, timeIn: newTimeIn, timeOut: newTimeOut, detail: newDetail, isApproving, ...(ptOverride && { punchType: ptOverride }) };
      };

      const records = emp.records.map((r) => {
        if (r.type === "driver_group") {
          const segments = r.segments.map((s) => patchTimes({ ...s, localStatus: effectiveStatus(s.id, s.localStatus) }));
          return { ...r, segments, hours: segments.reduce((sum, s) => !s.isFixedHours && (s.localStatus === "approved" || s.localStatus === "resolved") ? sum + (s.hours || 0) : sum, 0), isApproving: segments.some((s) => s.isApproving) };
        }
        if (r.type === "punch_group") {
          const punches = r.punches.map((p) => patchTimes({ ...p, localStatus: effectiveStatus(p.id, p.localStatus) }));
          return { ...r, punches, hours: punches.reduce((sum, p) => !p.isFixedHours && (p.localStatus === "approved" || p.localStatus === "resolved") ? sum + (p.hours || 0) : sum, 0) };
        }
        return patchTimes({ ...r, localStatus: effectiveStatus(r.id, r.localStatus) });
      });

      // Flatten actionable records — driver segments and punch sub-rows counted individually
      // Absent and unsynced rows are display-only and not counted as actionable.
      const actionableFlat = [];
      let unsyncedCount = 0;
      records.forEach((r) => {
        if (r.type === "driver_group") {
          r.segments.forEach((s) => actionableFlat.push(s));
        } else if (r.type === "punch_group") {
          r.punches.forEach((p) => actionableFlat.push(p));
        } else if (r.type === "unsynced") {
          unsyncedCount++;
        } else if (!["rest", "leave", "absent"].includes(r.type) && !r.actions?.includes("pre-approved")) {
          actionableFlat.push(r);
        }
      });

      const approved   = actionableFlat.filter((r) => r.localStatus === "approved" || r.localStatus === "resolved").length;
      const empOTBlocks     = otBlocks.filter((b) => b.userId === emp.id);
      const pendingOTBlocks = empOTBlocks.filter((b) => (localOTBlockStatus[b.id] || b.status) === "pending").length;
      const pending    = actionableFlat.filter((r) => !r.localStatus).length + pendingOTBlocks;
      const punchHours = records.reduce((s, r) => {
        if (r.type === "leave") return s;
        if (r.type === "punch_group" || r.type === "driver_group") return s + (r.hours || 0);
        return r.localStatus === "approved" ? s + (r.hours || 0) : s;
      }, 0);
      const leaveHours = records.filter((r) => r.type === "leave").reduce((s, r) => s + (r.payableHours ?? r.hours ?? 0), 0);
      // BB-089: SV payable is the fixed row (already includes paid leave) plus approved
      // off-day OT blocks — not punches + leaves. OT is taken from the blocks, not the
      // approved off-day punches, which carry the same hours. The fixed row counts as one
      // approved item.
      const fixedHours = fixedHoursRows.find((f) => (f.userId || f.user?.id) === emp.id) || null;
      // BB-169: paid Holiday Leave days. Shown beside the totals, never in OT (OT counts worked hours only)
      const empHL = holidayLeave.filter((g) => g.userId === emp.id);
      const hlExtra = { holidayLeave: empHL, holidayLeaveHours: empHL.reduce((t, g) => t + (Number(g.hours) || 0), 0) };
      if (fixedHours) {
        const otHours = empOTBlocks
          .filter((b) => (localOTBlockStatus[b.id] || b.status) === "approved")
          .reduce((s, b) => s + (Number(b.breakdown?.otHours ?? b.otHours) || 0), 0);
        return {
          ...emp, records, approved: approved + 1, pending, unsyncedCount,
          totalHours: (Number(fixedHours.hours) || 0) + otHours,
          punchHours: Number(fixedHours.regularHours) || 0,
          leaveHours: Number(fixedHours.leaveHours) || 0,
          otHours,
          otBlocks: empOTBlocks, fixedHours, ...hlExtra,
        };
      }
      return { ...emp, records, approved, pending, unsyncedCount, totalHours: punchHours + leaveHours, punchHours, leaveHours, otBlocks: empOTBlocks, fixedHours: null, ...hlExtra };
    });
  }, [employees, localStatus, localApprovedTimes, approvingIds, resetIds, otBlocks, localOTBlockStatus, localPunchType, fixedHoursRows, holidayLeave]);

  // Dates that have at least one TRAINING punch across all employees — used to show the
  // Training Day badge/toggle on date sub-headers in non-driver employee cards.
  const trainingDates = useMemo(() => {
    const s = new Set();
    for (const emp of mergedEmployees) {
      for (const r of emp.records) {
        if (r.type === "punch_group") {
          if (r.punches.some((p) => p.punchType === "TRAINING")) s.add(r.date);
        } else if (r.punchType === "TRAINING") {
          s.add(r.date);
        }
      }
    }
    return s;
  }, [mergedEmployees]);

  // BB-095: punches eligible for whole-day Training designation, grouped by date across ALL
  // employees (unfiltered). Server only accepts pending REGULAR/TRAINING punches, so anything
  // approved/excluded or mid-approval is skipped here rather than sent and rejected.
  const trainingDayPunchesByDate = useMemo(() => {
    const byDate = new Map();
    const add = (empId, p) => {
      if (!p.date || p.date === "—") return;
      if (!p.actions?.includes("toggle-training") || p.localStatus || p.isApproving) return;
      if (!byDate.has(p.date)) byDate.set(p.date, { date: p.date, punches: [], employeeIds: new Set() });
      const entry = byDate.get(p.date);
      entry.punches.push(p);
      entry.employeeIds.add(empId);
    };
    for (const emp of mergedEmployees) {
      for (const r of emp.records) {
        if (r.type === "punch_group") r.punches.forEach((p) => add(emp.id, p));
        else add(emp.id, r);
      }
    }
    return byDate;
  }, [mergedEmployees]);

  // Sorted chronologically by earliest raw timeIn — the `date` key is a display label ("Oct 7").
  const trainingDayCandidates = useMemo(() =>
    [...trainingDayPunchesByDate.values()].map((e) => ({
      date:            e.date,
      sortKey:         Math.min(...e.punches.map((p) => (p.rawTimeIn ? new Date(p.rawTimeIn).getTime() : Infinity))),
      employeeCount:   e.employeeIds.size,
      regularPending:  e.punches.filter((p) => p.punchType !== "TRAINING").length,
      trainingPending: e.punches.filter((p) => p.punchType === "TRAINING").length,
    })).sort((a, b) => a.sortKey - b.sortKey),
  [trainingDayPunchesByDate]);

  // Global stats
  const globalStats = useMemo(() => {
    const totalActionable = mergedEmployees.reduce((s, e) => s + e.approved + e.pending, 0);
    const totalApproved   = mergedEmployees.reduce((s, e) => s + e.approved, 0);
    const totalPending    = mergedEmployees.reduce((s, e) => s + e.pending, 0);
    const totalHours      = mergedEmployees.reduce((s, e) => s + e.totalHours, 0);
    const totalFlagged    = mergedEmployees.filter((e) =>
      e.records.some((r) => isRecordFlagged(r, { includeConflict: true }))
    ).length;
    const pct = totalActionable > 0 ? Math.round(((totalApproved) / totalActionable) * 100) : 0;
    return { totalActionable, totalApproved, totalPending, totalHours, totalFlagged, pct };
  }, [mergedEmployees]);

  // Update DOM stats imperatively to avoid re-renders of the sticky header
  useEffect(() => {
    const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    set("stat-total",     globalStats.totalActionable);
    set("stat-approved",  globalStats.totalApproved);
    set("stat-unreviewed",globalStats.totalPending);
    set("stat-flagged",   globalStats.totalFlagged);
    set("stat-hours",     globalStats.totalHours.toFixed(1) + "h");
    const fill = document.getElementById("progress-fill");
    if (fill) fill.style.width = globalStats.pct + "%";
  }, [globalStats]);

  // Filtered employees
  const filteredEmployees = useMemo(() => {
    const activeChips = chips.filter((c) => c.active).map((c) => c.id);
    return mergedEmployees.filter((emp) => {
      // Tab filter
      if (activeTab === "flagged"  && !emp.records.some((r) => isRecordFlagged(r, { includeConflict: true }))) return false;
      if (activeTab === "approved" && emp.pending > 0) return false;
      if (activeTab === "excluded" && !emp.records.some((r) => {
        if (r.type === "punch_group") return r.punches.some((p) => p.localStatus === "excluded" && !p.isFixedHours);
        return r.localStatus === "excluded" && !r.isFixedHours;
      })) return false;
      // Search
      if (search && !emp.name.toLowerCase().includes(search.toLowerCase()) && !emp.email.toLowerCase().includes(search.toLowerCase())) return false;
      // Chips
      if (activeChips.includes("late")        && !emp.records.some((r) => {
        if (r.type === "driver_group") return r.segments.some((s) => s.tags?.some((t) => t.cls === "late"));
        if (r.type === "punch_group")  return r.punches.some((p) => p.tags?.some((t) => t.cls === "late"));
        return r.tags?.some((t) => t.cls === "late");
      })) return false;
      if (activeChips.includes("unscheduled") && !emp.records.some((r) => {
        if (r.type === "punch_group") return r.punches.some((p) => p.type === "unscheduled");
        return r.type === "unscheduled";
      })) return false;
      if (activeChips.includes("ot")          && !emp.hasOT && !(emp.otBlocks?.length > 0))                        return false;
      if (activeChips.includes("conflict")    && !emp.records.some((r) => {
        if (r.type === "punch_group") return r.punches.some((p) => p.type === "conflict");
        return r.type === "conflict";
      })) return false;
      if (activeChips.includes("leave")       && !emp.records.some((r) => r.type === "leave"))                      return false;
      if (activeChips.includes("training") && !emp.records.some((r) => {
        if (r.type === "punch_group") return r.punches.some((p) => p.punchType === "TRAINING");
        return r.punchType === "TRAINING";
      })) return false;
      return true;
    }).sort((a, b) => b.totalHours - a.totalHours);
  }, [mergedEmployees, activeTab, search, chips]);

  const tabs = useMemo(() => [
    { id: "all",      label: "All",      count: mergedEmployees.length },
    { id: "flagged",  label: "Flagged",  count: mergedEmployees.filter((e) => e.records.some((r) => isRecordFlagged(r, { includeConflict: true }))).length },
    { id: "approved", label: "Approved", count: mergedEmployees.filter((e) => e.pending === 0 && e.approved > 0).length },
    { id: "excluded", label: "Excluded", count: mergedEmployees.filter((e) => e.records.some((r) => {
      if (r.type === "punch_group") return r.punches.some((p) => p.localStatus === "excluded" && !p.isFixedHours);
      return r.localStatus === "excluded" && !r.isFixedHours;
    })).length },
  ], [mergedEmployees]);

  const getDepartmentName = useCallback(
    (id) => departments.find((d) => d.id === id)?.name || "No Department",
    [departments]
  );

  // ─────────────────────────────────────────────────────────────────────
  // ACTIONS
  // ─────────────────────────────────────────────────────────────────────
  const findRecord = useCallback((recId) => {
    for (const emp of mergedEmployees) {
      for (const r of emp.records) {
        if (r.type === "driver_group") {
          const seg = r.segments.find((s) => s.id === recId);
          if (seg) return seg;
        } else if (r.type === "punch_group") {
          const punch = r.punches.find((p) => p.id === recId);
          if (punch) return punch;
        } else if (r.id === recId) {
          return r;
        }
      }
    }
    return null;
  }, [mergedEmployees]);

  const doApprove = useCallback(async (recId, options = {}) => {
    // quiet: the caller shows the error itself (the Edit dialog, under its fields) → rethrown with err.code
    const { withOT = false, approvalMode, shiftId, editedClockIn, editedClockOut, notes, reason, quiet = false } = options;
    setLocalStatus((s) => ({ ...s, [recId]: "approved" }));
    setApprovingIds((s) => { const n = new Set(s); n.add(recId); return n; });
    if (approvalMode === "schedule" && shiftId) {
      setUsedShifts((s) => ({ ...s, [recId]: shiftId }));
    }
    try {
      const rec = findRecord(recId);
      if (!rec) return;

      const payload = { action: "approve" };
      if (approvalMode) {
        payload.approvalMode = approvalMode;
        if (approvalMode === "schedule" && shiftId) payload.shiftId = shiftId;
        if (approvalMode === "edit") {
          if (editedClockIn)  payload.editedClockIn  = editedClockIn;
          if (editedClockOut) payload.editedClockOut = editedClockOut;
        }
      }
      // withOT is DayCare-only; harmlessly ignored by server for BNC
      if (withOT) payload.withOT = true;
      if (notes)  payload.notes  = notes;
      if (reason) payload.reason = reason; // BB-121: Edit reason (required by the server, 5–500 chars)

      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/api/cutoff-periods/${cutoffId}/approvals/${rec.id}`,
        {
          method: "PATCH",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      if (!res.ok) {
        // BB-149: show the server's reason as-is (e.g. open training punch refused)
        let message = "", code = null;
        try {
          const j = await res.json();
          code = j?.code || null;
          // BB-161: the day has a pending OT request; it must be decided first
          message = j?.code === "OT_REQUEST_PENDING"
            ? "This day has a pending OT request. Approve or reject it first, then approve the punch."
            : j?.message || j?.error || "";
        } catch { /* non-JSON body */ }
        const e = new Error(message);
        e.code = code;
        throw e;
      }
      // BB-105: no "Approved" toast — the row's status change is confirmation enough.
      // Keep approvingIds active — refreshApprovals clears it once the GET /approvals
      // completes and employees are rebuilt with enriched hours from enrichApprovals.
      await refreshApprovals(recId);
    } catch (err) {
      setLocalStatus((s) => { const n = { ...s }; delete n[recId]; return n; });
      setApprovingIds((s) => { const n = new Set(s); n.delete(recId); return n; });
      if (approvalMode === "schedule" && shiftId) {
        setUsedShifts((s) => { const n = { ...s }; delete n[recId]; return n; });
      }
      if (quiet) throw err;
      toast.error(err?.message || "Failed to approve");
    }
  }, [token, cutoffId, findRecord, refreshApprovals]);

  const handleApproveSchedule = useCallback((rec) => {
    // Segments: the window is authoritative, no picker.
    // DayCare regular: the server now sends availableShifts (BB-121) — one shift = no picker,
    // several = picker required (SHIFT_REQUIRED), none = Scheduled refused (NO_SHIFT_FOR_DAY).
    const shifts = rec.availableShifts || [];
    const { blocked, sole } = schedulePick(rec); // BB-168
    if (blocked) { toast.warning(SHIFT_ON_LEAVE_MSG); return; }
    if (rec.segmentType !== null || (!isBNC && (!rec.shiftsKnown || shifts.length === 1))) {
      doApprove(rec.id, { approvalMode: "schedule" });
      return;
    }
    if (shifts.length === 0) {
      toast.warning(isBNC
        ? "No shift assigned for this date — use Approve Raw Time instead."
        : "No shift found for this day. Add the shift first, then approve. Raw, Edit and Exclude still work.");
      return;
    }
    // Collect shiftIds already used by sibling records on the same date so the
    // picker can gray them out and prevent double-booking the same shift.
    const usedShiftIds = new Set();
    for (const emp of mergedEmployees) {
      for (const r of emp.records) {
        const candidates =
          r.type === "punch_group"  ? r.punches  :
          r.type === "driver_group" ? r.segments :
          [r];
        for (const candidate of candidates) {
          if (
            candidate.id !== rec.id &&
            candidate.date === rec.date &&
            (localStatus[candidate.id] === "approved" || candidate.localStatus === "approved") &&
            usedShifts[candidate.id]
          ) {
            usedShiftIds.add(usedShifts[candidate.id]);
          }
        }
      }
    }

    // BB-168: leave ruled out the other shifts → nothing to ask
    if (sole && (sole.onLeave || !usedShiftIds.has(sole.id))) {
      doApprove(rec.id, { approvalMode: "schedule", shiftId: sole.id });
      return;
    }

    setShiftPickerModal({ recId: rec.id, shifts, usedShiftIds, suggestedId: rec.suggestedShift?.id || null, timeIn: rec.timeIn, timeOut: rec.timeOut, rawTimeIn: rec.originalTimeIn || rec.rawTimeIn });
  }, [doApprove, mergedEmployees, localStatus, usedShifts]);

  const doConflict = useCallback(async (recId, choice) => {
    setLocalStatus((s) => ({ ...s, [recId]: "resolved" }));
    try {
      const rec = findRecord(recId);
      if (!rec) return;
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/api/cutoff-periods/${cutoffId}/approvals/${rec.id}/conflict`,
        {
          method: "PATCH",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ choice }),
        }
      );
      if (!res.ok) throw new Error();
      // BB-125: the server's message says how many hours were returned (or asks for a
      // manual review if the revert failed) — prefer it over the generic fallback.
      const body = await res.json().catch(() => null);
      // BB-168: honoring the punch can shorten the leave day (leaveShortened, keptHours) instead of reverting it
      const fallback = choice !== "punch" ? "Leave honored — punch excluded"
        : body?.data?.leaveShortened ? `Punch honored — leave shortened${body.data.keptHours != null ? ` to ${fmtHLHours(body.data.keptHours)}` : ""}`
        : "Punch honored — leave day reverted";
      toast.success(body?.message || fallback);
    } catch {
      setLocalStatus((s) => { const n = { ...s }; delete n[recId]; return n; });
      toast.error("Failed to resolve conflict");
    }
  }, [token, cutoffId, findRecord]);

  const confirmExclude = useCallback(async () => {
    if (!excludeReason) { toast.error("Please select a reason"); return; }
    const { recId } = excludeModal;
    setIsSaving(true);
    setLocalStatus((s) => ({ ...s, [recId]: "excluded" }));
    try {
      const rec = findRecord(recId);
      if (!rec) return;
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/api/cutoff-periods/${cutoffId}/approvals/${rec.id}`,
        {
          method: "PATCH",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ action: "exclude", reason: excludeReason, notes: excludeNote }),
        }
      );
      if (!res.ok) throw new Error();
      toast.success("Record excluded");
      setExcludeModal(null);
      setExcludeReason("");
      setExcludeNote("");
      await refreshApprovals(recId);
      refreshOTBlocks(); // every company gets otBlocks now (server 2026-11-27), incl. DayCare + Daily
    } catch {
      setLocalStatus((s) => { const n = { ...s }; delete n[recId]; return n; });
      toast.error("Failed to exclude record");
    } finally {
      setIsSaving(false);
    }
  }, [token, cutoffId, excludeModal, excludeReason, excludeNote, findRecord, refreshApprovals, refreshOTBlocks]);

  // BB-089: PATCH /cutoff-periods/:id/fixed-hours/:fixedHoursId — open cutoffs only
  const openFixedHoursEdit = useCallback((row) => {
    setFixedHoursModal(row);
    setFixedHoursInput(row.hours != null ? String(row.hours) : "");
    setFixedHoursNotes(row.notes || "");
  }, []);

  const confirmFixedHoursEdit = useCallback(async () => {
    if (!fixedHoursModal) return;
    const hours = Number(fixedHoursInput);
    if (fixedHoursInput.trim() === "" || !Number.isFinite(hours) || hours < 0 || hours > 999) {
      toast.error("Hours must be between 0 and 999");
      return;
    }
    setIsSaving(true);
    try {
      const body = { hours };
      if (fixedHoursNotes.trim()) body.notes = fixedHoursNotes.trim();
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/api/cutoff-periods/${cutoffId}/fixed-hours/${fixedHoursModal.id}`,
        {
          method: "PATCH",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "Failed to update fixed hours");
      // BB-170: reload instead of merging — the PATCH answer has no `absences` (manual override) and only
      // the editor's id, so the row would miss "Set by …" until the next load.
      await refreshApprovals();
      toast.success(data.message || "Fixed hours updated");
      setFixedHoursModal(null);
    } catch (err) {
      toast.error(err.message || "Failed to update fixed hours");
    } finally {
      setIsSaving(false);
    }
  }, [token, cutoffId, fixedHoursModal, fixedHoursInput, fixedHoursNotes, refreshApprovals]);

  // BB-170: drop the manual override — hours go back to the calculated value (flat hours − absent days)
  const [fixedHoursAutoId, setFixedHoursAutoId] = useState(null);
  const applyCalculatedFixedHours = useCallback(async (row) => {
    if (!row?.id || fixedHoursAutoId) return;
    setFixedHoursAutoId(row.id);
    try {
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/api/cutoff-periods/${cutoffId}/fixed-hours/${row.id}`,
        {
          method: "PATCH",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ auto: true }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "");
      await refreshApprovals();
      toast.success(data.message || "Fixed hours set back to the calculated value.");
    } catch (err) {
      toast.error(err.message || "Couldn't switch back to the calculated hours");
    } finally {
      setFixedHoursAutoId(null);
    }
  }, [token, cutoffId, fixedHoursAutoId, refreshApprovals]);

  const doBulkApprove = useCallback(async (empId, approvalMode) => {
    const emp = mergedEmployees.find((e) => e.id === empId);
    if (!emp) return;

    const requiredAction = approvalMode === "schedule" ? "approve-schedule" : "approve-raw";
    const toApprove = collectBulkApprovable(emp, requiredAction).map((r) => ({ recId: r.id, timeLogId: r.timeLogId }));

    if (toApprove.length === 0) return;

    const recIds     = toApprove.map((x) => x.recId);
    const timeLogIds = toApprove.map((x) => x.timeLogId).filter(Boolean);

    // Optimistic update
    setLocalStatus((s) => {
      const n = { ...s };
      recIds.forEach((id) => { n[id] = "approved"; });
      return n;
    });

    try {
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/api/cutoff-periods/${cutoffId}/approvals/bulk`,
        {
          method: "PATCH",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ action: "approve", approvalMode, timeLogIds }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Bulk approve failed");
      const failed = Number(data.data?.failed) || 0;
      // BB-121: Scheduled bulk leaves multi-shift days (needsShiftPick) and no-shift days (noShift) pending
      // BB-161: days with a pending OT request (pre-approval rule) are skipped too
      const skipped = (data.data?.needsShiftPick?.length || 0) + (data.data?.noShift?.length || 0) + (data.data?.otRequestPending?.length || 0);
      if (skipped > 0 && failed === 0) {
        const parts = [];
        if (data.data?.needsShiftPick?.length) parts.push(`${data.data.needsShiftPick.length} need a shift picked (approve them one by one)`);
        if (data.data?.noShift?.length) parts.push(`${data.data.noShift.length} have no shift that day (add the shift, or use Raw)`);
        if (data.data?.otRequestPending?.length) parts.push(`${data.data.otRequestPending.length} have a pending OT request (decide it first)`);
        toast.warning(`${data.data?.approved ?? 0} approved · ${skipped} left pending`, { description: parts.join(" · ") });
        await refreshApprovals();
        setLocalStatus((s) => {
          const n = { ...s };
          recIds.forEach((id) => { delete n[id]; });
          return n;
        });
      } else if (failed > 0) {
        // BB-149: some rows were refused (e.g. an open training punch). Reload from the
        // server, then drop the optimistic "approved" so refused rows show as pending again.
        toast.warning(
          data.message || `${data.data?.approved ?? 0} approved, ${failed} failed`,
          { description: "Open training punches can't be approved until the employee clocks out." }
        );
        await refreshApprovals();
        setLocalStatus((s) => {
          const n = { ...s };
          recIds.forEach((id) => { delete n[id]; });
          return n;
        });
      } else {
        toast.success(`${data.data?.approved ?? toApprove.length} record(s) approved`);
      }
      refreshOTBlocks(); // every company gets otBlocks now (server 2026-11-27)
      reloadFacePhotos(); // BB-141: approved punches hide their photos
    } catch (err) {
      setLocalStatus((s) => {
        const n = { ...s };
        recIds.forEach((id) => { delete n[id]; });
        return n;
      });
      toast.error(err.message || "Bulk approve failed");
    }
  }, [token, cutoffId, mergedEmployees, refreshOTBlocks, reloadFacePhotos, refreshApprovals]);

  const doBulkApproveRaw      = useCallback((empId) => doBulkApprove(empId, "raw"),      [doBulkApprove]);

  // BB-104: approving raw hours on a punch with no schedule that day asks first.
  const requestApproveRaw = useCallback((recId) => {
    const rec = findRecord(recId);
    if (!rec?.noSchedule) { doApprove(recId, { approvalMode: "raw" }); return; }
    const emp = mergedEmployees.find((e) => e.records.some((r) =>
      r.id === recId || r.punches?.some((p) => p.id === recId) || r.segments?.some((s) => s.id === recId)));
    setRawConfirm({ recId, employeeName: emp?.name || "This employee", date: rec.date, timeIn: rec.timeIn, timeOut: rec.timeOut });
  }, [findRecord, doApprove, mergedEmployees]);

  const requestBulkApproveRaw = useCallback((empId) => {
    const emp = mergedEmployees.find((e) => e.id === empId);
    if (!emp) return;
    const recs = collectBulkApprovable(emp, "approve-raw");
    const unscheduled = recs.filter((r) => r.noSchedule).length;
    if (unscheduled === 0) { doBulkApproveRaw(empId); return; }
    setRawConfirm({ empId, employeeName: emp.name, total: recs.length, unscheduled });
  }, [mergedEmployees, doBulkApproveRaw]);

  const confirmRawApproval = () => {
    if (!rawConfirm) return;
    if (rawConfirm.empId) doBulkApproveRaw(rawConfirm.empId);
    else doApprove(rawConfirm.recId, { approvalMode: "raw" });
    setRawConfirm(null);
  };
  const doBulkApproveSchedule = useCallback((empId) => doBulkApprove(empId, "schedule"), [doBulkApprove]);

  const localOTRef = useRef(localOTBlockStatus);
  localOTRef.current = localOTBlockStatus;
  // action: "approve" | "exclude" | "reset" (BB-121: reset puts a decided block back to pending)
  const doOTBlock = useCallback(async (blockId, action) => {
    const nextStatus = action === "approve" ? "approved" : action === "reset" ? "pending" : "excluded";
    const before = localOTRef.current[blockId]; // to put back if the request fails
    setLocalOTBlockStatus((s) => ({ ...s, [blockId]: nextStatus }));
    try {
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/api/cutoff-periods/${cutoffId}/ot-blocks/${blockId}`,
        {
          method: "PATCH",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        }
      );
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.message || "");
      }
      toast.success(action === "approve" ? "OT block approved" : action === "reset" ? "OT back to pending" : "OT block excluded");
      if (action === "reset") refreshOTBlocks(); // the block's approver / note are cleared on the server
    } catch (err) {
      setLocalOTBlockStatus((s) => { const n = { ...s }; if (before) n[blockId] = before; else delete n[blockId]; return n; });
      toast.error(err.message || (action === "reset" ? "Couldn't reset the OT" : `Failed to ${action} OT block`));
    }
  }, [token, cutoffId, refreshOTBlocks]);

  const doReset = useCallback(async (recId) => {
    setResetIds((s) => new Set([...s, recId]));
    setLocalStatus((s) => { const n = { ...s }; delete n[recId]; return n; });
    setApprovingIds((s) => { const n = new Set(s); n.add(recId); return n; });
    try {
      const rec = findRecord(recId);
      if (!rec) return;
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/api/cutoff-periods/${cutoffId}/approvals/${rec.id}/reset`,
        {
          method: "PATCH",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        }
      );
      if (!res.ok) throw new Error();
      toast.success("Approval reset — record returned to pending");
      // Keep approvingIds active — refreshApprovals clears it once the GET /approvals
      // completes and employees are rebuilt with the restored pending-state hours.
      await refreshApprovals(recId);
    } catch {
      setResetIds((s) => { const n = new Set(s); n.delete(recId); return n; });
      setApprovingIds((s) => { const n = new Set(s); n.delete(recId); return n; });
      toast.error("Failed to reset approval");
    }
  }, [token, cutoffId, findRecord, refreshApprovals]);

  const doSetPunchType = useCallback(async (recId, targetType) => {
    const prevType = localPunchType[recId];
    setLocalPunchType((s) => ({ ...s, [recId]: targetType }));
    try {
      const rec = findRecord(recId);
      if (!rec) return;
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/api/cutoff-periods/${cutoffId}/approvals/${rec.id}/set-punch-type`,
        {
          method: "PATCH",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ punchType: targetType }),
        }
      );
      if (!res.ok) throw new Error();
      const data = await res.json();
      toast.success(targetType === "TRAINING" ? "Punch marked as Training" : "Punch marked as Regular");
      if (targetType === "TRAINING" && (data.data?.excludedSegmentCount ?? 0) > 0) {
        await refreshApprovals(recId);
      }
    } catch {
      setLocalPunchType((s) => {
        const n = { ...s };
        if (prevType != null) n[recId] = prevType; else delete n[recId];
        return n;
      });
      toast.error("Failed to update punch type");
    }
  }, [token, cutoffId, findRecord, localPunchType, refreshApprovals]);

  // BB-095: whole-day Training designation across all employees.
  // Returns { ok, failed } so the Training Day dialog knows whether to close.
  const doSetPunchTypeForDate = useCallback(async (date, targetType) => {
    // Only pending punches not already at the target type — the server rejects anything else
    const targets = (trainingDayPunchesByDate.get(date)?.punches ?? [])
      .filter((p) => (targetType === "TRAINING") !== (p.punchType === "TRAINING"));
    if (targets.length === 0) {
      toast.info("No eligible punches on this date to update");
      return { ok: 0, failed: 0 };
    }

    // Optimistic update — remember previous overrides so failed ones can be restored individually
    const prevOverrides = Object.fromEntries(targets.map((r) => [r.id, localPunchType[r.id]]));
    setLocalPunchType((s) => {
      const n = { ...s };
      targets.forEach((r) => { n[r.id] = targetType; });
      return n;
    });

    // Fire all API calls in parallel — one per approval record
    const results = await Promise.allSettled(
      targets.map((rec) =>
        fetch(
          `${process.env.NEXT_PUBLIC_API_URL}/api/cutoff-periods/${cutoffId}/approvals/${rec.id}/set-punch-type`,
          {
            method: "PATCH",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ punchType: targetType }),
          }
        ).then(async (r) => { if (!r.ok) throw new Error(); return r.json(); })
      )
    );

    // Successful PATCHes are already persisted server-side — roll back only the ones that failed
    const failedIds = targets.filter((_, i) => results[i].status === "rejected").map((r) => r.id);
    const failed = failedIds.length;
    const ok     = targets.length - failed;
    if (failed > 0) {
      setLocalPunchType((s) => {
        const n = { ...s };
        failedIds.forEach((id) => {
          if (prevOverrides[id] != null) n[id] = prevOverrides[id]; else delete n[id];
        });
        return n;
      });
    }

    const label   = targetType === "TRAINING" ? "marked as Training" : "reset to Regular";
    const punches = (n) => `${n} ${n === 1 ? "punch" : "punches"}`;
    if (ok === 0)        toast.error(`Failed to update ${punches(failed)} on ${date} — no changes saved`);
    else if (failed > 0) toast.warning(`${ok} of ${punches(targets.length)} on ${date} ${label} — ${failed} failed`);
    else                 toast.success(`${punches(ok)} on ${date} ${label}`);

    // Refresh when the server auto-excluded DA segments, or when a partial failure may have
    // left local state out of sync with the server
    const anyExcluded = targetType === "TRAINING" && results.some(
      (r) => r.status === "fulfilled" && (r.value?.data?.excludedSegmentCount ?? 0) > 0
    );
    if (anyExcluded || (failed > 0 && ok > 0)) await refreshApprovals(targets[0]?.id);

    return { ok, failed };
  }, [token, cutoffId, trainingDayPunchesByDate, localPunchType, refreshApprovals]);

  const confirmFinalize = useCallback(async () => {
    setIsSaving(true);
    try {
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/api/cutoff-periods/${cutoffId}/finalize`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        }
      );
      if (!res.ok) throw new Error();
      toast.success("Cutoff period finalized and locked");
      setFinalizeModal(false);
      router.push("/dashboard/company/cutoff-periods");
    } catch {
      toast.error("Failed to finalize cutoff period");
    } finally {
      setIsSaving(false);
    }
  }, [token, cutoffId, router]);

  const finalizeReady = globalStats.totalPending === 0 && mergedEmployees.length > 0;

  // BB-161: OT pre-approval rule. byKey = "userId|YYYY-MM-DD" → the day's request (approved wins
  // over pending). The rows read it through OtPreApprovalContext (see OtRequestLine).
  const otPre = useMemo(() => {
    const enabled = otPreApproval?.enabled === true;
    const byKey = new Map();
    if (enabled) {
      for (const q of otRequests) {
        const k = `${q.userId}|${String(q.date).slice(0, 10)}`;
        const cur = byKey.get(k);
        if (!cur || (cur.status !== "approved" && q.status === "approved")) byKey.set(k, q);
      }
    }
    return {
      enabled,
      byKey,
      decide: (request, action) => setOtDecision({ request, action }),
    };
  }, [otPreApproval, otRequests]);

  return {
    cutoffId,
    token,
    router,
    otPre,              // BB-161
    otDecision,         // BB-161
    setOtDecision,      // BB-161
    facePhotos, // BB-141
    cutoff,
    setCutoff,
    departments,
    setDepartments,
    employees,
    setEmployees,
    isLoading,
    setIsLoading,
    syncing,
    setSyncing,
    companyTimezone,
    setCompanyTimezone,
    isBNC,
    setIsBNC,
    otBasis,
    setOtBasis,
    otBlocks,
    setOTBlocks,
    dailyOtThresholdHours,
    setDailyOtThresholdHours,
    cutoffOtThresholdHours,
    setCutoffOtThresholdHours,
    fixedHoursRows,
    setFixedHoursRows,
    holidayLeave,       // BB-169
    gracePeriodMinutes,
    earlyClockInGraceMinutes,
    earlyClockOutGraceMinutes,
    shiftByTimeLog,
    leaveConflictAutoRevert,
    setLeaveConflictAutoRevert,
    localStatus,
    setLocalStatus,
    localApprovedTimes,
    setLocalApprovedTimes,
    approvingIds,
    setApprovingIds,
    localOTBlockStatus,
    setLocalOTBlockStatus,
    resetIds,
    setResetIds,
    localPunchType,
    setLocalPunchType,
    refreshingOT,
    setRefreshingOT,
    driverMapRef,
    editModal,
    setEditModal,
    editedClockIn,
    setEditedClockIn,
    editedClockOut,
    setEditedClockOut,
    editNotes,
    setEditNotes,
    excludeModal,
    setExcludeModal,
    rawConfirm,
    setRawConfirm,
    finalizeModal,
    setFinalizeModal,
    shiftPickerModal,
    setShiftPickerModal,
    usedShifts,
    setUsedShifts,
    isSaving,
    setIsSaving,
    excludeReason,
    setExcludeReason,
    excludeNote,
    setExcludeNote,
    fixedHoursModal,
    setFixedHoursModal,
    fixedHoursInput,
    setFixedHoursInput,
    fixedHoursNotes,
    setFixedHoursNotes,
    trainingDayModal,
    setTrainingDayModal,
    trainingDayDate,
    setTrainingDayDate,
    trainingDaySaving,
    setTrainingDaySaving,
    openEmpId,
    setOpenEmpId,
    activeTab,
    setActiveTab,
    search,
    setSearch,
    chips,
    setChips,
    fetchData,
    refreshOTBlocks,
    refreshApprovals,
    doSync,
    buildDetails,
    buildUnsyncedRecord,
    groupRecordsByDate,
    mergedEmployees,
    trainingDates,
    trainingDayPunchesByDate,
    trainingDayCandidates,
    globalStats,
    filteredEmployees,
    tabs,
    getDepartmentName,
    findRecord,
    doApprove,
    handleApproveSchedule,
    doConflict,
    confirmExclude,
    openFixedHoursEdit,
    confirmFixedHoursEdit,
    applyCalculatedFixedHours,
    fixedHoursAutoId,
    doBulkApprove,
    doBulkApproveRaw,
    requestApproveRaw,
    requestBulkApproveRaw,
    confirmRawApproval,
    doBulkApproveSchedule,
    doOTBlock,
    doReset,
    doSetPunchType,
    doSetPunchTypeForDate,
    confirmFinalize,
    finalizeReady,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// SYNC OVERLAY
// ─────────────────────────────────────────────────────────────────────────────
export function SyncOverlay({ syncing }) {
  return (
    <>
      {/* ── Sync overlay — blocks all interaction while sync + re-fetch is in flight ── */}
      {/* Portaled to document.body so `fixed inset-0` centers on the actual viewport
          instead of DashboardLayoutClient's transformed (framer-motion `y`) content wrapper. */}
      <ModalPortal>
      <AnimatePresence>
        {syncing && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-[60] flex items-center justify-center bg-neutral-900/50 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.92, opacity: 0, y: 8 }}
              animate={{ scale: 1,    opacity: 1, y: 0 }}
              exit={{    scale: 0.92, opacity: 0, y: 8 }}
              transition={{ duration: 0.22, delay: 0.06 }}
              className="bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl border border-neutral-200 dark:border-neutral-700 px-8 py-8 max-w-sm w-full mx-4 flex flex-col items-center gap-5 text-center"
            >
              {/* Pulsing icon ring */}
              <div className="relative w-16 h-16 flex items-center justify-center">
                <span className="absolute inset-0 rounded-full bg-blue-400/30 animate-ping" />
                <span className="absolute inset-1.5 rounded-full bg-blue-100 dark:bg-blue-900/40" />
                <RefreshCw className="relative w-7 h-7 text-blue-600 dark:text-blue-400 animate-spin" />
              </div>

              {/* Copy */}
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100">Syncing Records</h3>
                <p className="text-sm text-neutral-500 dark:text-neutral-400 leading-relaxed">
                  Scanning for new employees and punch records added after this cutoff was created.
                </p>
              </div>

              {/* Indeterminate progress bar */}
              <div className="w-full h-1 bg-neutral-100 dark:bg-neutral-800 rounded-full overflow-hidden">
                <motion.div
                  className="h-full w-1/2 bg-blue-500 rounded-full"
                  animate={{ x: ["-100%", "200%"] }}
                  transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
                />
              </div>

              <p className="text-xs text-neutral-400 dark:text-neutral-500">
                Please wait — this may take a moment
              </p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      </ModalPortal>
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// DIALOGS — Edit, Exclude, Fixed hours, Training day, Shift picker, Raw confirm, Finalize
// ─────────────────────────────────────────────────────────────────────────────
// skip: dialogs a page renders itself (Calendar page: ["exclude"])
// ─────────────────────────────────────────────────────────────────────────────
// BB-170: fixed-hours summary (List row + Calendar card). Flat hours are a cap; each absent rostered
// day comes off. `absences` is null on locked / processed cutoffs (and on a server before BB-170):
// then only the stored hours show, as before.
// ─────────────────────────────────────────────────────────────────────────────
const fhNum = (n) => parseFloat(Number(n || 0).toFixed(2)).toString();
/** "2026-12-11" → "Fri, Dec 11" — a plain date, never shifted by a zone */
export const fmtPlainDay = (ymd) => (ymd
  ? new Date(`${String(ymd).slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })
  : "");
export const ABSENCE_REASON = { no_punch: "no punch", unpaid_leave: "unpaid leave", partly_unpaid_leave: "partly unpaid leave" };

export function fixedHoursEditor(row) {
  if (!row?.editedBy) return null;
  if (typeof row.editedBy === "object") {
    return `${row.editedBy.profile?.firstName || ""} ${row.editedBy.profile?.lastName || ""}`.trim() || "an admin";
  }
  return "an admin";
}

export function FixedHoursSummary({ row, companyTimezone, isOpen }) {
  if (!row) return null;
  const hours   = Number(row.hours) || 0;
  const leave   = Number(row.leaveHours) || 0;
  const regular = Number(row.regularHours) || 0;
  const a       = row.absences || null;
  const manual  = a ? !!a.manualOverride : !!row.editedBy;
  const editor  = fixedHoursEditor(row);
  const absent  = a?.absentDates || [];
  const hlDates = (a?.holidayLeaveDates || []).map((d) => (typeof d === "string" ? d : d?.date)).filter(Boolean); // BB-169

  let line;
  if (a && !manual && a.noSchedule) {
    line = <strong className="text-amber-700 dark:text-amber-400">{fhNum(hours)}h · no roster in this cutoff, absences can't be checked</strong>;
  } else if (a && !manual && absent.length > 0) {
    line = <strong>{fhNum(a.baseHours)}h − {absent.length} absent day{absent.length === 1 ? "" : "s"} ({fhNum(a.deductedHours)}h) = {fhNum(hours)}h</strong>;
  } else if (a && !manual) {
    line = <strong>{fhNum(hours)}h · no absences</strong>;
  } else {
    line = <strong>Fixed hours: {fhNum(hours)}h</strong>;
  }

  return (
    <div className="space-y-0.5 text-xs text-neutral-700 dark:text-neutral-300">
      <div>
        {line}
        {leave > 0 && <span className="text-neutral-500"> · {fhNum(regular)} regular + {fhNum(leave)} leave</span>}
      </div>
      {manual && (
        <div className="text-[11px] text-neutral-500">
          Set by {editor || "an admin"}{row.editedAt ? ` on ${formatDateTime(row.editedAt, companyTimezone || "UTC")}` : ""}
          {a ? ` · calculated: ${fhNum(a.hours)}h` : ""}
        </div>
      )}
      {absent.length > 0 && (
        <ul className="text-[11px] text-neutral-500">
          {absent.map((d) => (
            <li key={d.date}>{fmtPlainDay(d.date)} · {ABSENCE_REASON[d.reason] || d.reason} · −{fhNum(d.deductedHours)}h</li>
          ))}
        </ul>
      )}
      {hlDates.length > 0 && (
        <div className="text-[11px] text-blue-700 dark:text-blue-300">
          Holiday Leave: {hlDates.map((d) => fmtPlainDay(d).replace(/^\w+, /, "")).join(", ")} (not deducted)
        </div>
      )}
      {a && isOpen && a.countedThrough && !a.noSchedule && (
        <div className="text-[11px] text-neutral-400">Counted through {fmtPlainDay(a.countedThrough)}</div>
      )}
      {row.notes && <div className="text-[11px] text-neutral-400 italic">{row.notes}</div>}
    </div>
  );
}

export function CutoffReviewDialogs({ r, skip = [] }) {
  return (
    <>
      <CutoffReviewDialogsInner r={r} skip={skip} />
      {/* BB-161: approve / reject a day's OT request from a punch row */}
      <OtDecisionDialog
        target={r.otDecision}
        onClose={() => r.setOtDecision(null)}
        onDone={() => r.refreshApprovals()}
        API_URL={process.env.NEXT_PUBLIC_API_URL}
        token={r.token}
      />
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// BB-161: OT pre-approval rule on the punch rows (List and Calendar pages)
// ─────────────────────────────────────────────────────────────────────────────
export const OtPreApprovalContext = React.createContext(null);

// One line under a regular punch: "OT approved 2h", "OT request pending 2h" + Approve / Reject,
// or "No OT request" when the punch runs past the shift. Nothing when the rule is off.
export function OtRequestLine({ rec, className = "" }) {
  const ot = React.useContext(OtPreApprovalContext);
  if (!ot?.enabled || !rec || rec.segmentType !== null || !rec.userId || !rec.dateKey) return null;
  const q = ot.byKey.get(`${rec.userId}|${rec.dateKey}`);
  if (!q) {
    if (!rec.pastShiftEnd) return null;
    return (
      <div className={`text-[11px] text-neutral-500 ${className}`}>
        No OT request · paid up to the schedule
      </div>
    );
  }
  if (q.status === "approved") {
    return (
      <div className={`text-[11px] font-medium text-green-700 dark:text-green-400 ${className}`} title={q.reason || undefined}>
        OT approved {fmtOtHours(q.hours)}
      </div>
    );
  }
  if (q.status !== "pending") return null;
  return (
    <div className={`flex flex-wrap items-center gap-1.5 text-[11px] ${className}`}>
      <span className="font-medium text-amber-700 dark:text-amber-400" title={q.reason || undefined}>
        OT request pending {fmtOtHours(q.hours)}
      </span>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); ot.decide(q, "approve"); }}
        className="rounded border px-1.5 py-0.5 font-medium hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Approve
      </button>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); ot.decide(q, "reject"); }}
        className="rounded border px-1.5 py-0.5 font-medium text-destructive hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Reject
      </button>
    </div>
  );
}

// One line near the approve buttons explaining the cap
export function OtRuleNote({ className = "" }) {
  const ot = React.useContext(OtPreApprovalContext);
  if (!ot?.enabled) return null;
  return (
    <p className={`text-xs text-neutral-600 dark:text-neutral-400 ${className}`}>
      <strong>Pre-approval:</strong> paid up to the schedule + approved OT. Early clock-ins and staying
      past that aren&apos;t paid. Decide a day&apos;s pending OT request before approving its punch.
    </p>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Edit & approve (List and Calendar). Corrected times in the company zone + a required reason
// (server: 5–500 characters, EDIT_REASON_REQUIRED). BB-121: shows the hours it will pay and keeps
// server errors in the dialog, by the field they belong to, instead of closing on a toast.
// ─────────────────────────────────────────────────────────────────────────────
function EditApproveDialog({ r }) {
  const {
    editModal, setEditModal, editedClockIn, setEditedClockIn, editedClockOut, setEditedClockOut,
    editNotes, setEditNotes, doApprove, companyTimezone,
  } = r;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null); // { field: "reason" | "times" | null, message }
  const rec = editModal?.rec;

  // Reset the error whenever another punch is opened
  const recId = rec?.id;
  useEffect(() => { setErr(null); setBusy(false); }, [recId]);

  // Preview: clock-out − clock-in, less this punch's unpaid lunch (the server's figure for it).
  // About: the server applies its lunch rule again to the edited times.
  const inIso  = editedClockIn  ? fromCompanyTzInput(editedClockIn,  companyTimezone) : null;
  const outIso = editedClockOut ? fromCompanyTzInput(editedClockOut, companyTimezone) : null;
  const spanH  = inIso && outIso ? (new Date(outIso) - new Date(inIso)) / 3600000 : null;
  const lunchH = rec?.lunchDeductionMinutes != null ? rec.lunchDeductionMinutes / 60 : 0;
  const payH   = spanH != null && spanH > 0 ? Math.max(0, spanH - lunchH) : null;
  const badOrder = spanH != null && spanH <= 0;
  const reasonLen = editNotes.trim().length;

  const close = () => { if (!busy) setEditModal(null); };

  const save = async () => {
    if (!rec || busy) return;
    setBusy(true);
    setErr(null);
    try {
      await doApprove(rec.id, {
        approvalMode:   "edit",
        editedClockIn:  inIso  || undefined,
        editedClockOut: outIso || undefined,
        reason:         editNotes.trim(),
        quiet:          true,
      });
      setEditModal(null);
    } catch (e) {
      const field = e.code === "EDIT_REASON_REQUIRED" ? "reason" : /clock-?out|clock-?in|after/i.test(e.message || "") ? "times" : null;
      setErr({ field, message: e.message || "Couldn't save the edit." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!editModal} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent className="w-[90vw] sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Pencil className="w-4 h-4 text-amber-500" /> Edit Punch Log
          </DialogTitle>
          <DialogDescription>
            {rec?.date} — corrections will be applied on approval
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 pt-2">
          <div className="bg-neutral-50 dark:bg-neutral-800 rounded-xl p-3 text-sm space-y-1.5">
            <div className="flex justify-between"><span className="text-neutral-400">Original Clock-In</span><span className="font-semibold">{rec?.timeIn}</span></div>
            <div className="flex justify-between"><span className="text-neutral-400">Original Clock-Out</span><span className="font-semibold">{rec?.timeOut}</span></div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase tracking-wide text-neutral-500">Corrected Clock-In</Label>
              <Input type="datetime-local" value={editedClockIn} onChange={(e) => { setEditedClockIn(e.target.value); setErr(null); }} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase tracking-wide text-neutral-500">Corrected Clock-Out</Label>
              <Input type="datetime-local" value={editedClockOut} onChange={(e) => { setEditedClockOut(e.target.value); setErr(null); }} />
            </div>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
            <span className="text-neutral-400">Times are in the company timezone: <span className="font-medium text-neutral-600 dark:text-neutral-300">{companyTimezone}</span>. The clock-out can be on the next day.</span>
            {payH != null && (
              <span className="text-neutral-700 dark:text-neutral-200" title="Clock-out − clock-in, less this punch's unpaid lunch. The server applies its lunch rule on save.">
                Pays about <strong>{parseFloat(payH.toFixed(2))}h</strong>{lunchH > 0 ? ` (−${parseFloat(lunchH.toFixed(2))}h lunch)` : ""}
              </span>
            )}
          </div>
          {(badOrder || err?.field === "times") && (
            <p className="text-xs text-red-600 dark:text-red-400">{err?.field === "times" ? err.message : "The clock-out must be after the clock-in."}</p>
          )}
          <div className="space-y-1.5">
            <Label className="text-xs font-bold uppercase tracking-wide text-neutral-500">Reason for edit <span className="text-red-600">*</span></Label>
            <Input
              placeholder="Why the times are changed (required, for the audit trail)"
              value={editNotes}
              maxLength={500}
              onChange={(e) => { setEditNotes(e.target.value); if (err?.field === "reason") setErr(null); }}
              aria-invalid={(reasonLen > 0 && reasonLen < 5) || err?.field === "reason"}
            />
            {/* BB-121: the server requires 5–500 characters (EDIT_REASON_REQUIRED) */}
            <div className="flex justify-between text-xs">
              <span className={(reasonLen > 0 && reasonLen < 5) || err?.field === "reason" ? "text-red-600 dark:text-red-400" : "text-neutral-400"}>
                {err?.field === "reason" ? err.message : reasonLen < 5 ? "At least 5 characters." : ""}
              </span>
              <span className="text-neutral-400">{reasonLen}/500</span>
            </div>
          </div>
          {err && !err.field && <p className="text-sm text-red-600 dark:text-red-400">{err.message}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={close} disabled={busy}>Cancel</Button>
            <Button
              className="bg-green-500 hover:bg-green-600 gap-2"
              disabled={busy || badOrder || reasonLen < 5 || reasonLen > 500}
              onClick={save}
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Save & Approve
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CutoffReviewDialogsInner({ r, skip = [] }) {
  const {
    token,
    router,
    cutoff,
    setCutoff,
    departments,
    setDepartments,
    employees,
    setEmployees,
    isLoading,
    setIsLoading,
    syncing,
    setSyncing,
    companyTimezone,
    setCompanyTimezone,
    isBNC,
    setIsBNC,
    otBasis,
    setOtBasis,
    otBlocks,
    setOTBlocks,
    dailyOtThresholdHours,
    setDailyOtThresholdHours,
    cutoffOtThresholdHours,
    setCutoffOtThresholdHours,
    fixedHoursRows,
    setFixedHoursRows,
    leaveConflictAutoRevert,
    setLeaveConflictAutoRevert,
    localStatus,
    setLocalStatus,
    localApprovedTimes,
    setLocalApprovedTimes,
    approvingIds,
    setApprovingIds,
    localOTBlockStatus,
    setLocalOTBlockStatus,
    resetIds,
    setResetIds,
    localPunchType,
    setLocalPunchType,
    refreshingOT,
    setRefreshingOT,
    driverMapRef,
    editModal,
    setEditModal,
    editedClockIn,
    setEditedClockIn,
    editedClockOut,
    setEditedClockOut,
    editNotes,
    setEditNotes,
    excludeModal,
    setExcludeModal,
    rawConfirm,
    setRawConfirm,
    finalizeModal,
    setFinalizeModal,
    shiftPickerModal,
    setShiftPickerModal,
    usedShifts,
    setUsedShifts,
    isSaving,
    setIsSaving,
    excludeReason,
    setExcludeReason,
    excludeNote,
    setExcludeNote,
    fixedHoursModal,
    setFixedHoursModal,
    fixedHoursInput,
    setFixedHoursInput,
    fixedHoursNotes,
    setFixedHoursNotes,
    trainingDayModal,
    setTrainingDayModal,
    trainingDayDate,
    setTrainingDayDate,
    trainingDaySaving,
    setTrainingDaySaving,
    openEmpId,
    setOpenEmpId,
    activeTab,
    setActiveTab,
    search,
    setSearch,
    chips,
    setChips,
    fetchData,
    refreshOTBlocks,
    refreshApprovals,
    doSync,
    buildDetails,
    buildUnsyncedRecord,
    groupRecordsByDate,
    mergedEmployees,
    trainingDates,
    trainingDayPunchesByDate,
    trainingDayCandidates,
    globalStats,
    filteredEmployees,
    tabs,
    getDepartmentName,
    findRecord,
    doApprove,
    handleApproveSchedule,
    doConflict,
    confirmExclude,
    openFixedHoursEdit,
    confirmFixedHoursEdit,
    doBulkApprove,
    doBulkApproveRaw,
    requestApproveRaw,
    requestBulkApproveRaw,
    confirmRawApproval,
    doBulkApproveSchedule,
    doOTBlock,
    doReset,
    doSetPunchType,
    doSetPunchTypeForDate,
    confirmFinalize,
    finalizeReady,
  } = r;
  return (
    <>
      {/* ── Edit Modal ── */}
      <EditApproveDialog r={r} />

      {/* ── Exclude Modal ── */}
      <Dialog open={!!excludeModal && !skip.includes("exclude")} onOpenChange={() => setExcludeModal(null)}>
        <DialogContent className="w-[90vw] sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <XCircle className="w-4 h-4 text-red-500" /> Exclude Record
            </DialogTitle>
            <DialogDescription>
              This record will be removed from payroll. A reason is required for audit purposes.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase tracking-wide text-neutral-500">Reason *</Label>
              <Select value={excludeReason} onValueChange={setExcludeReason}>
                <SelectTrigger><SelectValue placeholder="Select a reason..." /></SelectTrigger>
                <SelectContent>
                  {EXCLUDE_REASONS.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase tracking-wide text-neutral-500">Additional Notes (optional)</Label>
              <Input
                placeholder="Any additional context for the audit log..."
                value={excludeNote}
                onChange={(e) => setExcludeNote(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setExcludeModal(null)}>Cancel</Button>
              <Button
                variant="destructive"
                className="gap-2"
                onClick={confirmExclude}
                disabled={isSaving || !excludeReason}
              >
                {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <X className="w-4 h-4" />}
                Confirm Exclusion
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Fixed Hours Edit Modal (BB-089) ── */}
      <Dialog open={!!fixedHoursModal} onOpenChange={(v) => !v && !isSaving && setFixedHoursModal(null)}>
        <DialogContent className="w-[90vw] sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Timer className="w-4 h-4 text-blue-500" /> Edit Fixed Hours
            </DialogTitle>
            <DialogDescription>
              Set this employee's hours for this cutoff. Paid leave is included in this total.
              A value set here stops the automatic recalculation (absent days); use “Use calculated hours” to go back.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase tracking-wide text-neutral-500">Hours *</Label>
              <Input
                type="number" min="0" max="999" step="0.5"
                className="font-mono"
                value={fixedHoursInput}
                onChange={(e) => setFixedHoursInput(e.target.value)}
              />
              <p className="text-[11px] text-neutral-400">Between 0 and 999.</p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase tracking-wide text-neutral-500">Notes (optional)</Label>
              <Input
                placeholder="e.g. Hired mid-cutoff"
                value={fixedHoursNotes}
                onChange={(e) => setFixedHoursNotes(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setFixedHoursModal(null)} disabled={isSaving}>Cancel</Button>
              <Button
                className="gap-2 bg-blue-500 hover:bg-blue-600 text-white"
                onClick={confirmFixedHoursEdit}
                disabled={isSaving || fixedHoursInput.trim() === ""}
              >
                {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                Save
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Training Day Modal (BB-095) — whole-day Training designation across all employees ── */}
      {(() => {
        const sel = trainingDayCandidates.find((c) => c.date === trainingDayDate) || null;
        const run = async (targetType) => {
          setTrainingDaySaving(targetType);
          const res = await doSetPunchTypeForDate(trainingDayDate, targetType);
          setTrainingDaySaving(null);
          if (res && res.failed === 0 && res.ok > 0) setTrainingDayModal(false);
        };
        return (
          <Dialog open={trainingDayModal} onOpenChange={(v) => !v && !trainingDaySaving && setTrainingDayModal(false)}>
            <DialogContent className="w-[90vw] sm:max-w-[500px] grid-cols-[minmax(0,1fr)]">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <GraduationCap className="w-4 h-4 text-amber-500" /> Training Day
                </DialogTitle>
                <DialogDescription>
                  Apply the Training punch type to every employee who punched on a date. Only pending punches are updated.
                </DialogDescription>
              </DialogHeader>
              <div className="min-w-0 space-y-4 pt-2">
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold uppercase tracking-wide text-neutral-500">Date *</Label>
                  <Select value={trainingDayDate} onValueChange={setTrainingDayDate} disabled={!!trainingDaySaving}>
                    <SelectTrigger><SelectValue placeholder="Select a date..." /></SelectTrigger>
                    <SelectContent>
                      {trainingDayCandidates.map((c) => (
                        <SelectItem key={c.date} value={c.date}>
                          <span className="flex items-center gap-2">
                            {c.date}
                            {trainingDates.has(c.date) && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                                <GraduationCap className="w-2.5 h-2.5" /> Training Day
                              </span>
                            )}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {sel && (
                  <div className="rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800/50 px-3 py-2.5 text-xs text-neutral-600 dark:text-neutral-300 space-y-1">
                    <p><span className="font-semibold">{sel.employeeCount}</span> {sel.employeeCount === 1 ? "employee" : "employees"} with pending punches on {sel.date}</p>
                    <p>
                      <span className="font-semibold">{sel.regularPending}</span> Regular ·{" "}
                      <span className={`font-semibold ${sel.trainingPending > 0 ? "text-amber-600 dark:text-amber-400" : ""}`}>{sel.trainingPending}</span> Training
                    </p>
                    <p className="text-[11px] text-neutral-400">
                      Marking as Training also auto-excludes pending driver/aide segments for those employees on that day.
                    </p>
                  </div>
                )}
                <div className="flex flex-wrap justify-end gap-2 pt-2">
                  <Button variant="outline" onClick={() => setTrainingDayModal(false)} disabled={!!trainingDaySaving}>Cancel</Button>
                  <Button
                    variant="outline"
                    className="gap-2"
                    onClick={() => run("REGULAR")}
                    disabled={!!trainingDaySaving || !sel || sel.trainingPending === 0}
                  >
                    {trainingDaySaving === "REGULAR" ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
                    Revert to Regular{sel?.trainingPending ? ` (${sel.trainingPending})` : ""}
                  </Button>
                  <Button
                    className="gap-2 bg-amber-500 hover:bg-amber-600 text-white"
                    onClick={() => run("TRAINING")}
                    disabled={!!trainingDaySaving || !sel || sel.regularPending === 0}
                  >
                    {trainingDaySaving === "TRAINING" ? <Loader2 className="w-4 h-4 animate-spin" /> : <GraduationCap className="w-4 h-4" />}
                    Mark as Training{sel?.regularPending ? ` (${sel.regularPending})` : ""}
                  </Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>
        );
      })()}

      {/* ── Shift Picker Modal (B&C, or a DayCare day with several shifts — Approve Schedule) ──
           BB-121: same restrained look as the Calendar's "Which shift is this?" dialog. */}
      <Dialog open={!!shiftPickerModal} onOpenChange={(open) => { if (!open) setShiftPickerModal(null); }}>
        <DialogContent className="w-[92vw] sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle className="text-base">Which shift is this?</DialogTitle>
            <DialogDescription>
              {shiftPickerModal?.shifts.some((s) => s.onLeave)
                ? "Scheduled pays the time worked in the shift you pick. Leave pays the rest."
                : "Pick the shift this punch belongs to. Scheduled pays against that shift's start and end."}
            </DialogDescription>
          </DialogHeader>
          {(shiftPickerModal?.timeIn || shiftPickerModal?.timeOut) && (() => {
            // Drop the repeated date on the clock-out when the punch ends the same day ("Nov 21, 3:59 PM → 10:01 PM")
            const tin = shiftPickerModal.timeIn || "—";
            let tout = shiftPickerModal.timeOut || "no clock-out";
            const day = tin.includes(", ") ? tin.slice(0, tin.lastIndexOf(", ") + 2) : null;
            if (day && tout.startsWith(day)) tout = tout.slice(day.length);
            return (
              <p className="text-xs text-neutral-500">
                Punch <span className="font-medium text-neutral-800 dark:text-neutral-200">{tin} → {tout}</span>
              </p>
            );
          })()}
          <div className="space-y-2">
            {shiftPickerModal?.shifts.map((shift) => {
              // BB-168: on a shift with leave each punch pays only its own worked part, so it can be picked again
              const alreadyUsed = !shift.onLeave && shiftPickerModal.usedShiftIds?.has(shift.id);
              const leaveNote = shiftLeaveNote(shift);
              const isUsed = alreadyUsed || fullyOnLeave(shift.onLeave);
              // BB-121: the server's best-match shift gets a tag; the admin's click is still the decision
              const isSuggested = !isUsed && shiftPickerModal.suggestedId === shift.id;
              const w = shiftWindowFor(shift, shiftPickerModal.rawTimeIn, companyTimezone);
              return (
                <button
                  key={shift.id}
                  type="button"
                  disabled={isUsed}
                  onClick={() => {
                    if (isUsed) return;
                    doApprove(shiftPickerModal.recId, { approvalMode: "schedule", shiftId: shift.id });
                    setShiftPickerModal(null);
                  }}
                  className={`w-full text-left rounded-lg border px-3 py-2.5 ${isUsed
                    ? "border-neutral-100 dark:border-neutral-800 cursor-not-allowed"
                    : `hover:border-orange-400 hover:bg-orange-50/50 dark:hover:bg-orange-950/20 ${isSuggested ? "border-orange-300 dark:border-orange-800" : "border-neutral-200 dark:border-neutral-800"}`}`}
                >
                  <p className={`flex items-center justify-between gap-2 text-sm font-semibold ${isUsed ? "text-neutral-400 dark:text-neutral-600" : "text-neutral-900 dark:text-neutral-100"}`}>
                    {shift.shiftName || "Shift"}
                    {isSuggested && <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border border-orange-200 dark:border-orange-900 text-orange-700 dark:text-orange-400">Best match</span>}
                    {alreadyUsed && <span className="text-[10px] font-medium text-neutral-400">Already used that day</span>}
                  </p>
                  <p className={`text-xs ${isUsed ? "text-neutral-400 dark:text-neutral-600" : "text-neutral-600 dark:text-neutral-300"}`}>
                    {w ? w.text : `${fmtShiftTime(shift.startTime) || "—"} – ${fmtShiftTime(shift.endTime) || "—"}`}
                    {w?.zoneText && <span className="text-neutral-400"> · {w.zoneText}</span>}
                  </p>
                  {leaveNote && <p className={`text-[11px] ${isUsed ? "text-neutral-400 dark:text-neutral-600" : "text-neutral-500"}`}>{leaveNote}</p>}
                </button>
              );
            })}
          </div>
          <div className="flex justify-end pt-1">
            <Button variant="outline" onClick={() => setShiftPickerModal(null)}>Cancel</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── BB-104: Approve Raw with no schedule — confirmation ── */}
      <Dialog open={!!rawConfirm} onOpenChange={(v) => !v && setRawConfirm(null)}>
        <DialogContent className="w-[90vw] sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500" /> Approve raw hours without a schedule?
            </DialogTitle>
            <DialogDescription>
              {rawConfirm?.empId
                ? `${rawConfirm.unscheduled} of the ${rawConfirm.total} punches for ${rawConfirm.employeeName} have no shift assigned for their day. They'll be approved as recorded, with no schedule to snap to.`
                : `${rawConfirm?.employeeName} has no shift assigned for this day. The punch will be approved as recorded, with no schedule to snap to.`}
            </DialogDescription>
          </DialogHeader>
          {rawConfirm && !rawConfirm.empId && (
            <div className="rounded-xl bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-3">
              <p className="text-[10px] font-bold uppercase tracking-wide text-neutral-400 mb-1.5">{rawConfirm.employeeName} · {rawConfirm.date}</p>
              <p className="font-mono text-sm font-semibold text-neutral-800 dark:text-neutral-200">
                {rawConfirm.timeIn} → {rawConfirm.timeOut}
              </p>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setRawConfirm(null)}>Cancel</Button>
            <Button onClick={confirmRawApproval} className="bg-blue-600 hover:bg-blue-700 text-white">
              <Clock className="w-4 h-4 mr-1.5" />
              {rawConfirm?.empId ? `Approve All ${rawConfirm.total} Raw` : "Approve Raw Hours"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Finalize Modal ── */}
      <Dialog open={finalizeModal} onOpenChange={setFinalizeModal}>
        <DialogContent className="w-[90vw] sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-orange-500" /> Finalize Cutoff Period
            </DialogTitle>
            <DialogDescription>
              {getDepartmentName(cutoff?.departmentId)} &nbsp;·&nbsp; {formatDate(cutoff?.periodStart)} – {formatDate(cutoff?.periodEnd)}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="flex items-start gap-3 p-4 rounded-xl bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800">
              <AlertTriangle className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" />
              <p className="text-sm text-red-700 dark:text-red-300 leading-relaxed">
                This action is <strong>permanent and non-reversible.</strong> Once finalized, all records will be locked and passed to payroll. No further edits are possible.
              </p>
            </div>
            <div className="space-y-2">
              {[
                { pass: globalStats.totalPending === 0, label: "All punch logs reviewed" },
                { pass: !mergedEmployees.some((e) => e.records.some((r) => r.type === "conflict" && !r.localStatus)), label: "All conflicts resolved" },
                { pass: true, label: "OT flags actioned" },
              ].map((item) => (
                <div key={item.label} className={`flex items-center gap-2.5 text-sm ${item.pass ? "text-green-700 dark:text-green-400" : "text-red-600"}`}>
                  {item.pass
                    ? <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                    : <XCircle className="w-4 h-4 flex-shrink-0" />}
                  {item.label}
                </div>
              ))}
            </div>
            <div className="bg-neutral-50 dark:bg-neutral-800 rounded-xl p-3 text-sm space-y-1.5">
              <div className="flex justify-between"><span className="text-neutral-400">Department</span><span className="font-semibold">{getDepartmentName(cutoff?.departmentId)}</span></div>
              <div className="flex justify-between"><span className="text-neutral-400">Period</span><span className="font-semibold">{formatDate(cutoff?.periodStart)} – {formatDate(cutoff?.periodEnd)}</span></div>
              <div className="flex justify-between"><span className="text-neutral-400">Payment Date</span><span className="font-semibold">{formatDate(cutoff?.paymentDate)}</span></div>
              <div className="flex justify-between"><span className="text-neutral-400">Total Approved Hours</span><span className="font-semibold">{globalStats.totalHours.toFixed(1)}h</span></div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setFinalizeModal(false)}>Cancel</Button>
              <Button
                className="bg-orange-500 hover:bg-orange-600 gap-2"
                onClick={confirmFinalize}
                disabled={isSaving || !finalizeReady}
              >
                {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                Finalize &amp; Lock
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
