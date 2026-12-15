"use client";
// components/Dashboard/DashboardContent/CompanyPanel/Settings/HolidayLeavePreview.jsx
//
// BB-169: Compute → preview → Apply / Cancel for one Holiday Leave.
// Compute saves nothing. Apply makes the server compute again and save what's true at that
// moment (not what's on screen). Cancel closes the preview; nothing is saved.

import { useEffect, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronRight, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { computeHolidayLeave, applyHolidayLeave, fmtHolidayDate, fmtHours } from "@/lib/holidaysApi";

const Tag = ({ tone = "neutral", children, title }) => {
  const cls = {
    neutral: "border-neutral-200 text-neutral-600 dark:border-neutral-700 dark:text-neutral-300",
    amber: "border-amber-300 text-amber-800 dark:border-amber-800 dark:text-amber-300",
    blue: "border-blue-200 text-blue-700 dark:border-blue-900 dark:text-blue-300",
  }[tone];
  return <span title={title} className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-semibold ${cls}`}>{children}</span>;
};

const fmtCutoff = (c) => `${fmtHolidayDate(c.start)} – ${fmtHolidayDate(c.end)}`;

export default function HolidayLeavePreview({ token, holiday, onClose, onApplied }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [computing, setComputing] = useState(true);
  const [applying, setApplying] = useState(false);
  const [showSkipped, setShowSkipped] = useState(false);

  const compute = async () => {
    setComputing(true);
    setError(null);
    try {
      const j = await computeHolidayLeave(token, holiday.id);
      setData(j?.data || null);
    } catch (e) {
      setError(e.message);
    } finally {
      setComputing(false);
    }
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { compute(); }, [holiday.id]);

  const apply = async () => {
    setApplying(true);
    try {
      const j = await applyHolidayLeave(token, holiday.id);
      const n = j?.data?.totals?.recipients ?? j?.data?.recipients?.length ?? 0;
      toast.success(`Holiday Leave applied to ${n} ${n === 1 ? "person" : "people"}.`);
      if (j?.data?.holiday) onApplied(j.data.holiday);
      onClose();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setApplying(false);
    }
  };

  const busy = computing || applying;
  const t = data?.totals;
  const removed = data?.removed?.length || 0;

  return (
    <Dialog open onOpenChange={(open) => !open && !applying && onClose()}>
      <DialogContent className="w-[95vw] sm:max-w-[820px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Holiday Leave preview</DialogTitle>
          <DialogDescription>
            {fmtHolidayDate(data?.date || holiday.date)} · {holiday.name}
            {t && <> · {t.recipients} {t.recipients === 1 ? "person" : "people"} · {fmtHours(t.hours)}</>}
          </DialogDescription>
        </DialogHeader>

        {computing && !data ? (
          <div className="py-12 flex items-center justify-center text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : error ? (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-900 p-3">
            <AlertTriangle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
            <p className="text-sm text-red-700 dark:text-red-300">{error}</p>
          </div>
        ) : data && (
          <div className="space-y-4">
            <p className="text-xs text-muted-foreground">
              Nothing is saved yet. Each person gets their own rostered hours that day, paid whether they work or not. Hours worked are paid on top.
            </p>

            {data.processedCutoffs?.length > 0 && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 dark:border-amber-900 p-3">
                <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
                <div className="text-sm text-amber-800 dark:text-amber-300 space-y-0.5">
                  {data.processedCutoffs.map((c) => (
                    <p key={c.id}>
                      Cutoff {fmtCutoff(c)} is already processed. Holiday Leave shows in reports, but that cutoff's payroll export stays as it was.
                    </p>
                  ))}
                </div>
              </div>
            )}

            {removed > 0 && (
              <p className="text-sm text-amber-800 dark:text-amber-300">
                {removed} {removed === 1 ? "person" : "people"} from the last apply will be removed.
              </p>
            )}

            {/* Recipients */}
            {data.recipients?.length ? (
              <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-neutral-200 dark:border-neutral-800 text-left text-xs uppercase tracking-wide text-neutral-500">
                      <th className="px-3 py-2 font-semibold">Employee</th>
                      <th className="px-3 py-2 font-semibold">Rostered</th>
                      <th className="px-3 py-2 font-semibold text-right">HL hours</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recipients.map((r) => (
                      <tr key={r.userId} className="border-b border-neutral-100 dark:border-neutral-900 last:border-0 align-top">
                        <td className="px-3 py-2.5">
                          <div className="font-semibold">{r.name}</div>
                          <div className="text-xs text-muted-foreground">{r.department?.name || "No department"}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="text-xs text-neutral-600 dark:text-neutral-300">
                            {r.shifts.map((s) => `${s.name} ${s.start}–${s.end}`).join(" · ")}
                          </div>
                          {(r.fixedHours || r.worked || r.leave?.length > 0 || (r.savedHours != null && r.savedHours !== r.hours)) && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {r.fixedHours && <Tag tone="blue">Fixed hours: inside the fixed rate</Tag>}
                              {r.worked && (
                                <Tag>
                                  Worked {fmtHours(r.worked.hours)}
                                  {r.worked.open && <span className="ml-1 text-amber-700 dark:text-amber-400">· open punch</span>}
                                </Tag>
                              )}
                              {r.leave?.map((l) => (
                                <Tag key={l.leaveId} tone="amber" title="Holiday Leave pays this day. Revert the leave if it shouldn't be charged too.">
                                  Leave filed: {l.type} {fmtHours(l.hours)} {l.isPaid ? "paid" : "unpaid"}
                                </Tag>
                              ))}
                              {r.savedHours != null && r.savedHours !== r.hours && <Tag>Last applied: {fmtHours(r.savedHours)}</Tag>}
                            </div>
                          )}
                          {r.leave?.length > 0 && (
                            <p className="mt-1 text-[11px] text-amber-800 dark:text-amber-300">
                              Holiday Leave pays this day. Revert the leave if it shouldn't be charged too.
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">{fmtHours(r.hours)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Nobody picked has a shift on the roster that day.</p>
            )}

            {/* Skipped */}
            {data.skipped?.length > 0 && (
              <div className="rounded-lg border border-neutral-200 dark:border-neutral-800">
                <button
                  type="button"
                  onClick={() => setShowSkipped((v) => !v)}
                  className="w-full flex items-center gap-2 px-3 py-2 text-sm font-semibold text-left"
                >
                  {showSkipped ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                  Skipped (no roster that day) · {data.skipped.length}
                </button>
                {showSkipped && (
                  <div className="px-3 pb-3 space-y-2">
                    <p className="text-xs text-muted-foreground">
                      Nothing rostered on this date, so no Holiday Leave. Add a shift on the roster, then compute again.
                    </p>
                    <ul className="text-sm space-y-0.5">
                      {data.skipped.map((s) => (
                        <li key={s.userId}>
                          {s.name} <span className="text-xs text-muted-foreground">· {s.department?.name || "No department"}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <Button variant="ghost" size="sm" className="gap-1.5" onClick={compute} disabled={busy}>
            {computing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Compute again
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} disabled={applying}>Cancel</Button>
            <Button className="gap-2 bg-orange-500 hover:bg-orange-600 text-white" onClick={apply} disabled={busy || !!error || !data}>
              {applying && <Loader2 className="w-4 h-4 animate-spin" />} Apply
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
