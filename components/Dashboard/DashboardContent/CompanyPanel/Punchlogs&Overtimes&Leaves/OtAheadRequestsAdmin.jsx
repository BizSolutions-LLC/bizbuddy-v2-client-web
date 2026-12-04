"use client";
// components/Dashboard/DashboardContent/CompanyPanel/Punchlogs&Overtimes&Leaves/OtAheadRequestsAdmin.jsx
//
// BB-161 (reworked 2026-12-04): "OT requests" on Employees Overtime Requests. Shown only in
// pre-approval mode (GET /api/overtime/requests → rule.enabled). Employees request OT during
// today's shift, so the list refreshes every minute while the tab is visible. Admins see the company,
// supervisors their team (server-side). Approve (hours may be lowered) / Reject, with a note.
// The after-the-punch OT list below it stays as it is (history).

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarClock, Check, Loader2, RefreshCw, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import OtStatusTag from "@/components/common/OtStatusTag";
import OtDecisionDialog from "@/components/common/OtDecisionDialog";
import { fmtOtDate, fmtOtHours, listOtRequests } from "@/lib/otRequestsApi";

const FILTERS = [
  { id: "pending", label: "Pending" },
  { id: "approved", label: "Approved" },
  { id: "all", label: "All" },
];

export default function OtAheadRequestsAdmin({ API_URL, token, myUserId }) {
  const [status, setStatus] = useState("pending");
  const [rule, setRule] = useState(null);
  const [requests, setRequests] = useState([]);
  const [counts, setCounts] = useState({ pending: 0, approved: 0 });
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [decision, setDecision] = useState(null); // { request, action }

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const d = await listOtRequests(API_URL, token, { status });
      setRule(d.rule);
      setRequests(d.requests);
      setCounts(d.counts);
    } catch {
      setRule(null); // server without BB-161: show nothing
    }
    setLoading(false);
  }, [API_URL, token, status]);

  useEffect(() => { load(); }, [load]);

  // Requests come in during the day: refresh quietly every minute while the tab is visible
  useEffect(() => {
    if (!rule?.enabled) return undefined;
    const id = setInterval(() => { if (document.visibilityState === "visible") load(); }, 60000);
    return () => clearInterval(id);
  }, [rule?.enabled, load]);

  const q = search.trim().toLowerCase();
  const shown = useMemo(
    () => requests.filter((r) => !q || [r.employee?.name, r.employee?.employeeId, r.employee?.department?.name, r.reason]
      .some((s) => String(s || "").toLowerCase().includes(q))),
    [requests, q]
  );

  if (!rule?.enabled) return null;

  return (
    <section className="rounded-xl border bg-card">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 px-4 py-3 border-b">
        <div>
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-orange-500" /> OT requests
            {counts.pending > 0 && (
              <span className="rounded-full bg-orange-500 px-1.5 text-[11px] font-semibold leading-5 text-white">{counts.pending}</span>
            )}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Pre-approval: employees request OT during their shift, and only approved OT is paid. Decide pending
            requests today, before the hours are worked.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border p-0.5 gap-0.5" role="group" aria-label="Status">
            {FILTERS.map((f) => (
              <Button
                key={f.id}
                type="button"
                size="sm"
                variant="ghost"
                aria-pressed={status === f.id}
                onClick={() => setStatus(f.id)}
                className={cn("h-7 px-2.5 text-xs", status === f.id && "bg-orange-500 text-white hover:bg-orange-600 hover:text-white")}
              >
                {f.label}{f.id === "pending" && counts.pending ? ` (${counts.pending})` : f.id === "approved" && counts.approved ? ` (${counts.approved})` : ""}
              </Button>
            ))}
          </div>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search employee…" className="h-8 pl-8 w-48 text-xs" />
          </div>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={load} disabled={loading} aria-label="Refresh">
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
          </Button>
        </div>
      </div>

      {loading && requests.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>
      ) : shown.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted-foreground">
          {q ? "No requests match this search." : status === "pending" ? "No OT requests waiting." : "No OT requests."}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-muted-foreground border-b">
                <th className="px-4 py-2 font-medium">Employee</th>
                <th className="px-2 py-2 font-medium">Day</th>
                <th className="px-2 py-2 font-medium">Hours</th>
                <th className="px-2 py-2 font-medium">Reason</th>
                <th className="px-2 py-2 font-medium">Status</th>
                <th className="px-4 py-2 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {shown.map((r) => {
                const own = myUserId && r.userId === myUserId;
                return (
                  <tr key={r.id} className="align-top">
                    <td className="px-4 py-2">
                      <div className="font-medium">{r.employee?.name || "—"}</div>
                      <div className="text-[11px] text-muted-foreground">
                        {[r.employee?.employeeId, r.employee?.department?.name].filter(Boolean).join(" · ")}
                      </div>
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap">{fmtOtDate(r.date)}</td>
                    <td className="px-2 py-2 font-mono">{fmtOtHours(r.hours)}</td>
                    <td className="px-2 py-2 max-w-[20rem]">
                      <div className="truncate" title={r.reason}>{r.reason}</div>
                      {r.approver?.name && <div className="text-[11px] text-muted-foreground">Sent to {r.approver.name}</div>}
                    </td>
                    <td className="px-2 py-2">
                      <OtStatusTag status={r.status} />
                      {r.decidedBy?.name && (
                        <div className="text-[11px] text-muted-foreground mt-1" title={r.decisionNote || undefined}>by {r.decidedBy.name}</div>
                      )}
                    </td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">
                      {r.status === "pending" && (own ? (
                        <span className="text-[11px] text-muted-foreground">Your own request</span>
                      ) : (
                        <div className="inline-flex gap-1">
                          <Button size="sm" variant="outline" className="h-7 px-2 text-xs gap-1" onClick={() => setDecision({ request: r, action: "approve" })}>
                            <Check className="h-3.5 w-3.5" /> Approve
                          </Button>
                          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs gap-1 text-destructive hover:text-destructive" onClick={() => setDecision({ request: r, action: "reject" })}>
                            <X className="h-3.5 w-3.5" /> Reject
                          </Button>
                        </div>
                      ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <OtDecisionDialog target={decision} onClose={() => setDecision(null)} onDone={load} API_URL={API_URL} token={token} />
    </section>
  );
}
