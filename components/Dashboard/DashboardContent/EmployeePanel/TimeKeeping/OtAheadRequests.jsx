"use client";
// components/Dashboard/DashboardContent/EmployeePanel/TimeKeeping/OtAheadRequests.jsx
//
// BB-161 (reworked 2026-12-04): OT pre-approval. Shown only while the company is in pre-approval
// mode (GET /api/overtime/requests/my → rule.enabled). Requests are always for TODAY (company zone,
// rule.today) and need a punch today.
//   variant="punch"    → Punch page: today's request (status, cancel while pending) + "Request OT"
//                        while the employee has punched in today.
//   variant="overtime" → Overtime page: the list of own requests; requesting happens on the Punch page.
// Cancel: own request while pending only (approved → ask the approver).

import { useCallback, useEffect, useState } from "react";
import { AlarmClockPlus, CalendarClock, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  OT_HOURS_MAX, OT_HOURS_MIN, cancelOtRequest, createOtRequest, fmtOtDate, fmtOtHours,
  getMyOtRequests, getOtApprovers, roundQuarter, ymdInZone,
} from "@/lib/otRequestsApi";
import OtStatusTag from "@/components/common/OtStatusTag";

const REASON_MAX = 500;
const OPEN = ["pending", "approved"];

export default function OtAheadRequests({
  API_URL, token, variant = "overtime",
  // Punch page only: decides whether "Request OT" shows
  isTimedIn = false, lastTimeInMs = null, companyTz = null,
}) {
  const [rule, setRule] = useState(null);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const { rule: r, requests: list } = await getMyOtRequests(API_URL, token);
      setRule(r);
      setRequests(list);
    } catch {
      setRule(null); // server without BB-161, or rule unreadable: show nothing
    }
    setLoading(false);
  }, [API_URL, token]);

  useEffect(() => { load(); }, [load]);

  if (!rule?.enabled) return null;

  const today = rule.today || "";
  const todays = requests.filter((r) => r.date === today);
  const openToday = todays.find((r) => OPEN.includes(r.status));
  // Punched in today: an open punch, or the last clock-in falls on today (company zone)
  const punchedToday = isTimedIn || (lastTimeInMs != null && ymdInZone(lastTimeInMs, companyTz) === today);
  const canRequest = variant === "punch" && punchedToday && !openToday;
  const list = variant === "punch" ? todays : requests;

  const doCancel = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await cancelOtRequest(API_URL, token, cancelTarget.id);
      toast.success("OT request cancelled");
      setCancelTarget(null);
      load();
    } catch (e) {
      toast.error(e.message || "Couldn't cancel the request");
    }
    setCancelling(false);
  };

  return (
    <section className="rounded-xl border bg-card">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-4 py-3 border-b">
        <div>
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-orange-500" />
            {variant === "punch" ? `Overtime today${today ? ` · ${fmtOtDate(today)}` : ""}` : "My OT requests"}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Your company approves overtime before it&apos;s worked. Request it during your shift; without an approved
            request, the day is paid up to your schedule.
            {variant === "overtime" && " Requests are made from the Punch page while you're clocked in."}
          </p>
        </div>
        {variant === "punch" && (
          <Button
            size="sm"
            className="bg-orange-500 hover:bg-orange-600 text-white gap-1.5 shrink-0"
            onClick={() => setOpen(true)}
            disabled={!canRequest}
            title={!punchedToday ? "Clock in first" : openToday ? "You already have a request for today" : undefined}
          >
            <AlarmClockPlus className="h-4 w-4" /> Request OT
          </Button>
        )}
      </div>

      {loading && list.length === 0 ? (
        <p className="px-4 py-4 text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>
      ) : list.length === 0 ? (
        <p className="px-4 py-4 text-sm text-muted-foreground">
          {variant === "punch"
            ? punchedToday ? "No OT requested today." : "Clock in to request OT for today."
            : "No OT requests yet."}
        </p>
      ) : (
        <ul className="divide-y">
          {list.map((r) => (
            <li key={r.id} className="px-4 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              {variant === "overtime" && <span className="font-medium min-w-[9rem]">{fmtOtDate(r.date)}</span>}
              <span className="font-mono">{fmtOtHours(r.hours)}</span>
              <OtStatusTag status={r.status} />
              {r.approver?.name && r.status === "pending" && (
                <span className="text-xs text-muted-foreground">with {r.approver.name}</span>
              )}
              <span className="text-muted-foreground truncate flex-1 min-w-[10rem]" title={r.reason}>{r.reason}</span>
              {r.decisionNote && (
                <span className="text-xs text-muted-foreground w-full sm:w-auto">
                  {r.decidedBy?.name ? `${r.decidedBy.name}: ` : ""}{r.decisionNote}
                </span>
              )}
              {r.status === "pending" && (
                <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setCancelTarget(r)}>
                  <X className="h-3.5 w-3.5" /> Cancel
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {variant === "punch" && (
        <RequestDialog
          open={open}
          onOpenChange={setOpen}
          today={today}
          API_URL={API_URL}
          token={token}
          onSaved={() => { setOpen(false); load(); }}
        />
      )}

      <Dialog open={!!cancelTarget} onOpenChange={(o) => { if (!o && !cancelling) setCancelTarget(null); }}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Cancel this OT request?</DialogTitle>
            <DialogDescription>
              {cancelTarget && `${fmtOtHours(cancelTarget.hours)} on ${fmtOtDate(cancelTarget.date)}.`} Your approver is told.
              Without an approved request, the day is paid up to your schedule.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelTarget(null)} disabled={cancelling}>Keep it</Button>
            <Button variant="destructive" onClick={doCancel} disabled={cancelling}>
              {cancelling && <Loader2 className="h-4 w-4 animate-spin" />} Cancel request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function RequestDialog({ open, onOpenChange, today, API_URL, token, onSaved }) {
  const [hours, setHours] = useState("");
  const [reason, setReason] = useState("");
  const [approverId, setApproverId] = useState("");
  const [approvers, setApprovers] = useState([]);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setHours("");
    setReason("");
    setApproverId("");
    setErrors({});
    getOtApprovers(API_URL, token)
      .then((list) => { setApprovers(list); if (list.length === 1) setApproverId(list[0].id); })
      .catch(() => setApprovers([]));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async () => {
    const e = {};
    const h = roundQuarter(hours);
    if (!(h >= OT_HOURS_MIN && h <= OT_HOURS_MAX)) e.hours = `Between ${OT_HOURS_MIN} and ${OT_HOURS_MAX} hours.`;
    if (!reason.trim()) e.reason = "Add a reason.";
    if (!approverId) e.approver = "Choose who should approve it.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      await createOtRequest(API_URL, token, { hours: h, reason: reason.trim(), approverId });
      toast.success(`OT requested: ${fmtOtHours(h)} for today`);
      onSaved();
    } catch (err) {
      if (err.code === "APPROVER_REQUIRED") setErrors({ approver: err.message });
      else toast.error(err.message || "Couldn't send the request");
    }
    setSaving(false);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!saving) onOpenChange(o); }}>
      <DialogContent className="w-[92vw] sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><AlarmClockPlus className="h-4 w-4 text-orange-500" /> Request OT for today</DialogTitle>
          <DialogDescription>
            {today ? `${fmtOtDate(today)}. ` : ""}Only approved hours past your schedule are paid as OT. Your approver gets a notification.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1 max-w-[12rem]">
            <Label htmlFor="ot-hours" className="text-xs">OT hours</Label>
            <Input id="ot-hours" type="number" inputMode="decimal" min={OT_HOURS_MIN} max={OT_HOURS_MAX} step="0.25"
              value={hours} onChange={(e) => setHours(e.target.value)} placeholder="e.g. 2"
              className={errors.hours ? "border-destructive" : ""} />
            {errors.hours
              ? <p className="text-xs text-destructive">{errors.hours}</p>
              : <p className="text-[11px] text-muted-foreground">Rounded to the quarter hour.</p>}
          </div>
          <div className="space-y-1">
            <Label htmlFor="ot-reason" className="text-xs">Reason</Label>
            <Textarea id="ot-reason" rows={3} maxLength={REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Parent meeting after class" className={errors.reason ? "border-destructive" : ""} />
            {errors.reason && <p className="text-xs text-destructive">{errors.reason}</p>}
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Approver</Label>
            <Select value={approverId} onValueChange={setApproverId}>
              <SelectTrigger className={errors.approver ? "border-destructive" : ""}>
                <SelectValue placeholder={approvers.length ? "Choose an approver" : "No approvers found"} />
              </SelectTrigger>
              <SelectContent>
                {approvers.map((a) => <SelectItem key={a.id} value={a.id}>{a.label}</SelectItem>)}
              </SelectContent>
            </Select>
            {errors.approver && <p className="text-xs text-destructive">{errors.approver}</p>}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button onClick={submit} disabled={saving} className="bg-orange-500 hover:bg-orange-600 text-white gap-1.5">
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} Send request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
