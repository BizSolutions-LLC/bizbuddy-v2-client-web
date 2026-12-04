"use client";
// components/common/OtDecisionDialog.jsx
// BB-161: approve or reject one OT request made ahead of time. Used by Employees Overtime
// Requests and the cutoff approvals page. Approve may lower the hours (never above the request).
// target = { request, action: "approve" | "reject" }; onDone(updated) after a successful save.

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { OT_HOURS_MIN, approveOtRequest, fmtOtDate, fmtOtHours, rejectOtRequest, roundQuarter } from "@/lib/otRequestsApi";

export default function OtDecisionDialog({ target, onClose, onDone, API_URL, token }) {
  const [hours, setHours] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const req = target?.request;
  const approving = target?.action === "approve";

  useEffect(() => {
    if (!target) return;
    setHours(String(target.request?.hours ?? ""));
    setNote("");
    setError(null);
  }, [target]);

  const save = async () => {
    if (!req) return;
    let h = null;
    if (approving) {
      h = roundQuarter(hours);
      if (!(h >= OT_HOURS_MIN && h <= Number(req.hours))) {
        setError(`Between ${OT_HOURS_MIN} and ${fmtOtHours(req.hours)} (the amount asked).`);
        return;
      }
    }
    setSaving(true);
    try {
      const updated = approving
        ? await approveOtRequest(API_URL, token, req.id, { note, hours: h === Number(req.hours) ? null : h })
        : await rejectOtRequest(API_URL, token, req.id, { note });
      toast.success(approving ? `OT approved: ${fmtOtHours(h)}` : "OT request rejected");
      onDone?.(updated);
      onClose();
    } catch (e) {
      toast.error(e.message || "Couldn't save the decision");
      if (e.code === "OT_REQUEST_CLOSED") { onDone?.(null); onClose(); }
    }
    setSaving(false);
  };

  const who = req?.employee?.name || "this employee";
  return (
    <Dialog open={!!target} onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="w-[92vw] sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>{approving ? "Approve OT request" : "Reject OT request"}</DialogTitle>
          <DialogDescription>
            {req && `${who} · ${fmtOtHours(req.hours)} on ${fmtOtDate(req.date)}.`}{" "}
            {approving
              ? "That day is paid up to the schedule plus the approved hours."
              : "That day is paid up to the schedule, with no OT."}
          </DialogDescription>
        </DialogHeader>
        {req?.reason && (
          <p className="text-sm rounded-md border px-3 py-2 whitespace-pre-wrap">
            <span className="text-xs text-muted-foreground block mb-0.5">Reason</span>{req.reason}
          </p>
        )}
        <div className="space-y-3">
          {approving && (
            <div className="space-y-1 max-w-[12rem]">
              <Label htmlFor="ot-approve-hours" className="text-xs">Approved hours</Label>
              <Input id="ot-approve-hours" type="number" inputMode="decimal" step="0.25" min={OT_HOURS_MIN} max={req?.hours}
                value={hours} onChange={(e) => { setHours(e.target.value); setError(null); }}
                className={error ? "border-destructive" : ""} />
              {error ? <p className="text-xs text-destructive">{error}</p>
                : <p className="text-[11px] text-muted-foreground">You can lower it, not raise it.</p>}
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="ot-decision-note" className="text-xs">Note (optional)</Label>
            <Textarea id="ot-decision-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button
            onClick={save}
            disabled={saving}
            variant={approving ? "default" : "destructive"}
            className={approving ? "bg-orange-500 hover:bg-orange-600 text-white" : ""}
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} {approving ? "Approve" : "Reject"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
