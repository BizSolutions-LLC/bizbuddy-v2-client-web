// components/Dashboard/DashboardContent/CompanyPanel/Punchlogs&Overtimes&Leaves/CutoffSyncButton.jsx
// BB-121: "Sync Records" as a background job with live steps (server 2026-11-27).
//   POST /api/cutoff-periods/:id/sync?async=1      → 202 { data: job }   (a second call returns the same job)
//   GET  /api/cutoff-periods/:id/sync/:syncId      → 200 { data: job }   (poll every 3 s)
//   GET  /api/cutoff-periods/:id/sync/current      → 200 { data: job | null } (re-attach after a reload)
//   404 SYNC_NOT_FOUND = the job was lost (server restart) → "Sync was interrupted. Run it again."
// While a job runs every write on the cutoff answers 409 SYNC_IN_PROGRESS; the page pauses its actions
// (onRunningChange). Admins / superadmins only — the caller hides this for everyone else.
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Loader2, RefreshCw, X, AlertCircle } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const API = process.env.NEXT_PUBLIC_API_URL;
const POLL_MS = 3000;
const STEP_LABEL = {
  employees:   "Check for new employees",
  punches:     "Pull punch records",
  recalculate: "Recalculate hours and overtime",
};

const fmtClock = (iso, tz) =>
  iso ? new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: tz || undefined }) : "";
const fmtDay = (iso, tz) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz || undefined }) : "";

/** One line under a step: what it found / where it is */
function stepDetail(step, tz) {
  if (!step) return "";
  if (step.status === "waiting") return "Waiting";
  if (step.status === "failed") return "Failed";
  if (step.key === "employees") {
    if (step.status !== "done") return "Working…";
    if (!step.count) return "None new";
    const names = (step.items || []).slice(0, 3).map((p) => `${p.name}${p.addedAt ? `, added ${fmtDay(p.addedAt, tz)}` : ""}`);
    const more = step.count > names.length ? ` +${step.count - names.length} more` : "";
    return `Found ${step.count}: ${names.join(" · ")}${more}`;
  }
  if (step.key === "punches") {
    if (step.status !== "done") return "Working…";
    return step.count ? `${step.count} new punch${step.count === 1 ? "" : "es"} added` : "None new";
  }
  if (step.key === "recalculate") {
    if (step.status === "running") return step.total ? `${step.done ?? 0} of ${step.total} punches` : "Working…";
    const parts = [`${step.recomputed ?? step.done ?? 0} recalculated`];
    if (step.failed) parts.push(`${step.failed} failed`);
    if (step.otChanged != null) parts.push(step.otChanged ? `OT changed on ${step.otChanged}` : "no OT changes");
    return parts.join(" · ");
  }
  return "";
}

function StepIcon({ status, n }) {
  if (status === "done") return <span className="w-7 h-7 shrink-0 rounded-full bg-green-600 text-white flex items-center justify-center"><Check className="w-4 h-4" strokeWidth={3} /></span>;
  if (status === "running") return <Loader2 className="w-7 h-7 shrink-0 text-orange-600 animate-spin" />;
  if (status === "failed") return <span className="w-7 h-7 shrink-0 rounded-full bg-red-600 text-white flex items-center justify-center"><X className="w-4 h-4" strokeWidth={3} /></span>;
  return <span className="w-7 h-7 shrink-0 rounded-full border-2 border-neutral-300 text-neutral-400 text-xs font-bold flex items-center justify-center dark:border-neutral-600">{n}</span>;
}

export default function CutoffSyncButton({ token, cutoffId, tz, lastSync, onDone, onRunningChange }) {
  const [job, setJob] = useState(null);          // latest job from the server
  const [open, setOpen] = useState(false);
  const [lost, setLost] = useState(false);       // SYNC_NOT_FOUND mid-run
  const [startError, setStartError] = useState(null);
  const timer = useRef(null);
  const finishedRef = useRef(null);               // syncId whose "done" we already handled

  const running = job?.status === "running";
  useEffect(() => { onRunningChange?.(running); }, [running]); // eslint-disable-line react-hooks/exhaustive-deps

  const stopPolling = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };

  const handleJob = useCallback((j) => {
    setJob(j);
    if (j && j.status !== "running" && finishedRef.current !== j.syncId) {
      finishedRef.current = j.syncId;
      if (j.status === "done") onDone?.(j);
    }
  }, [onDone]);

  const poll = useCallback(async (syncId) => {
    stopPolling();
    try {
      const res = await fetch(`${API}/api/cutoff-periods/${cutoffId}/sync/${encodeURIComponent(syncId)}`, {
        headers: { Authorization: `Bearer ${token}` }, cache: "no-store",
      });
      const j = await res.json().catch(() => ({}));
      if (res.status === 404) { setLost(true); setJob((prev) => (prev ? { ...prev, status: "failed" } : prev)); return; }
      if (!res.ok) throw new Error(j.message || "Sync status unavailable");
      handleJob(j.data);
      if (j.data?.status === "running") timer.current = setTimeout(() => poll(syncId), POLL_MS);
    } catch {
      // network blip: try again on the next tick
      timer.current = setTimeout(() => poll(syncId), POLL_MS);
    }
  }, [token, cutoffId, handleJob]);

  // Re-attach to a running sync after a reload (or when another admin started one)
  useEffect(() => {
    if (!token || !cutoffId) return undefined;
    let cancelled = false;
    fetch(`${API}/api/cutoff-periods/${cutoffId}/sync/current`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (cancelled || !j?.data) return;
        if (j.data.status === "running") { finishedRef.current = null; setJob(j.data); poll(j.data.syncId); }
      })
      .catch(() => {});
    return () => { cancelled = true; stopPolling(); };
  }, [token, cutoffId]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async () => {
    setLost(false); setStartError(null); setOpen(true);
    try {
      const res = await fetch(`${API}/api/cutoff-periods/${cutoffId}/sync?async=1`, {
        method: "POST", headers: { Authorization: `Bearer ${token}` },
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.message || "Sync couldn't start");
      finishedRef.current = null;
      handleJob(j.data);
      if (j.data?.status === "running") poll(j.data.syncId);
    } catch (e) {
      setStartError(e.message);
    }
  };

  const steps = job?.steps || [];
  const doneCount = steps.filter((s) => s.status === "done").length;
  const current = Math.min(steps.length || 3, doneCount + (running ? 1 : 0));
  const recalc = steps.find((s) => s.key === "recalculate");
  // Bar: two quick steps then the recalculation's own done/total
  const pct = !job ? 0 : job.status === "done" ? 100
    : Math.round(((doneCount + (recalc?.status === "running" && recalc.total ? (recalc.done || 0) / recalc.total : 0)) / (steps.length || 3)) * 100);
  const since = job?.since || lastSync?.at || null;
  // After a sync finishes here, show its time until the page reloads the cutoff
  const last = job?.status === "done" && job.finishedAt ? { at: job.finishedAt, by: null } : lastSync;

  const summary = job?.status === "done" ? (() => {
    const e = steps.find((s) => s.key === "employees")?.count || 0;
    const p = steps.find((s) => s.key === "punches")?.count || 0;
    const parts = [];
    if (e) parts.push(`${e} new employee${e === 1 ? "" : "s"}`);
    parts.push(`${p} new punch${p === 1 ? "" : "es"}`);
    if (recalc) parts.push(`${recalc.recomputed ?? recalc.done ?? 0} recalculated`);
    if (recalc?.otChanged) parts.push(`OT changed on ${recalc.otChanged}`);
    return parts.join(" · ");
  })() : null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={(e) => { if (!running && !open) { e.preventDefault(); start(); } }}
          className={`h-9 px-3 inline-flex items-center gap-2 rounded-lg border text-sm font-semibold transition-colors ${
            running
              ? "border-orange-300 bg-orange-50 text-orange-800 dark:border-orange-800 dark:bg-orange-950/30 dark:text-orange-300"
              : "border-neutral-300 bg-white text-neutral-800 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
          }`}
          title={last?.at ? `Last synced ${fmtDay(last.at, tz)}, ${fmtClock(last.at, tz)}${last.by?.name ? ` by ${last.by.name}` : ""}` : "Not synced yet"}
        >
          {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          {running ? `Syncing ${current}/${steps.length || 3}` : "Sync"}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(92vw,380px)] p-0 overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-4 pt-3.5 pb-2.5">
          <div className="min-w-0">
            <p className="text-base font-bold text-neutral-900 dark:text-neutral-100">
              {running ? "Syncing records" : job?.status === "done" ? "Sync finished" : job?.status === "failed" || lost ? "Sync stopped" : "Sync records"}
            </p>
            <p className="text-xs text-neutral-500">
              {since ? `New employees and punches added after ${fmtDay(since, tz)}, ${fmtClock(since, tz)}` : "First sync of this cutoff: everything in the period"}
            </p>
          </div>
          <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200"><X className="w-4 h-4" /></button>
        </div>
        <div className="h-1 bg-neutral-100 dark:bg-neutral-800">
          {/* width = share of the sync done */}
          <div className={`h-full transition-all ${job?.status === "failed" || lost ? "bg-red-500" : "bg-orange-600"}`} style={{ width: `${pct}%` }} />
        </div>

        <div className="px-4 py-1 divide-y divide-neutral-100 dark:divide-neutral-800">
          {(steps.length ? steps : ["employees", "punches", "recalculate"].map((key) => ({ key, status: "waiting" }))).map((st, i) => (
            <div key={st.key} className="flex items-start gap-3 py-3">
              <StepIcon status={startError && !job ? "waiting" : st.status} n={i + 1} />
              <div className="min-w-0 flex-1">
                <p className={`text-sm font-semibold ${st.status === "waiting" ? "text-neutral-400" : "text-neutral-900 dark:text-neutral-100"}`}>
                  {STEP_LABEL[st.key] || st.key}{st.key === "punches" && since ? ` added since ${fmtClock(since, tz)}` : ""}
                </p>
                <p className={`text-xs ${st.status === "done" && st.key === "employees" && st.count ? "text-green-700 dark:text-green-400" : st.status === "failed" ? "text-red-600 dark:text-red-400" : "text-neutral-500"}`}>
                  {stepDetail(st, tz)}
                </p>
              </div>
            </div>
          ))}
        </div>

        <div className="px-4 py-3 border-t border-neutral-100 dark:border-neutral-800 text-xs space-y-2">
          {startError && <p className="flex items-start gap-1.5 text-red-600 dark:text-red-400"><AlertCircle className="w-3.5 h-3.5 mt-px flex-shrink-0" />{startError}</p>}
          {lost && <p className="flex items-start gap-1.5 text-red-600 dark:text-red-400"><AlertCircle className="w-3.5 h-3.5 mt-px flex-shrink-0" />Sync was interrupted. Run it again.</p>}
          {job?.status === "failed" && !lost && job.error && <p className="flex items-start gap-1.5 text-red-600 dark:text-red-400"><AlertCircle className="w-3.5 h-3.5 mt-px flex-shrink-0" />{job.error}</p>}
          {running && <p className="text-neutral-500">You can keep reviewing while this runs. Approvals are paused until it finishes.</p>}
          {summary && <p className="text-neutral-700 dark:text-neutral-300"><strong>Done.</strong> {summary}</p>}
          {!running && (
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 flex-1 text-neutral-400">
                {last?.at ? `Last synced ${fmtDay(last.at, tz)}, ${fmtClock(last.at, tz)}${last.by?.name ? ` by ${last.by.name}` : ""}` : "Not synced yet"}
              </span>
              <button type="button" onClick={start} className="shrink-0 whitespace-nowrap h-8 px-3 rounded-md bg-orange-700 hover:bg-orange-800 text-white font-semibold dark:bg-orange-600">
                {job || lost || startError ? "Sync again" : "Start sync"}
              </button>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
