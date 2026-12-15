"use client";

// Deactivate / reactivate an account (PUT /api/employee/:id { status }). Takes the place of Delete on
// this page (Carlo, 2026-12-15): deleting an employee also deletes their time logs on the server.

import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export default function DeactivateEmployeeDialog({ open, name, reactivate = false, withChanges = false, busy, onConfirm, onClose }) {
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{reactivate ? `Reactivate ${name}?` : `Deactivate ${name}?`}</DialogTitle>
          <DialogDescription>
            {reactivate
              ? "They'll be able to sign in and use BizBuddy again."
              : "They'll be signed out and can't use BizBuddy until the account is set back to Active."}
            {withChanges && " Your other changes will be saved as well."}
          </DialogDescription>
        </DialogHeader>
        {!reactivate && (
          <p className="rounded-md border px-3 py-2 text-sm text-muted-foreground">
            Nothing is deleted: their profile, time logs and schedules stay.
          </p>
        )}
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            variant={reactivate ? "default" : "destructive"}
            className={reactivate ? "bg-orange-500 text-white hover:bg-orange-600" : undefined}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {reactivate ? "Reactivate account" : "Deactivate account"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
