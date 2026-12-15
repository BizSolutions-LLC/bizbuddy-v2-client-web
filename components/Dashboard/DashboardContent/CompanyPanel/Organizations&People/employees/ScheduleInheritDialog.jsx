"use client";

// "Apply Department Schedules": after someone joins a department that has active schedules.
// Moved out of Employees.jsx unchanged.

import { CalendarDays, CheckSquare, Loader2, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export default function ScheduleInheritDialog({ modal, setModal, onApply, onSkip }) {
  return (
    <>
        {/* Schedule Inherit Modal */}
        <Dialog
          open={modal.open}
          onOpenChange={(open) => {
            if (!open && !modal.applying) {
              setModal((m) => ({ ...m, open: false }));
              onSkip();
            }
          }}
        >
          <DialogContent className="sm:max-w-lg dark:border-white/10">
            <div className="h-1 w-full bg-orange-500 -mt-6 mb-4" />
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <div className="p-2 rounded-full bg-orange-100 text-orange-500 dark:bg-orange-900/30 dark:text-orange-400">
                  <CalendarDays className="h-5 w-5" />
                </div>
                Apply Department Schedules
              </DialogTitle>
              <DialogDescription>
                <strong>{modal.employeeName}</strong> was added to{" "}
                <strong>{modal.departmentName}</strong>. This department has{" "}
                {modal.schedules.length} active schedule(s). Select which to apply.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 py-2">
              {/* Select All / Deselect All */}
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">
                  {modal.selectedIds.length} of {modal.schedules.length} selected
                </span>
                <button
                  type="button"
                  className="text-orange-500 hover:text-orange-600 font-medium"
                  onClick={() => {
                    const allSelected = modal.selectedIds.length === modal.schedules.length;
                    setModal((m) => ({
                      ...m,
                      selectedIds: allSelected ? [] : m.schedules.map((s) => s.id),
                    }));
                  }}
                >
                  {modal.selectedIds.length === modal.schedules.length
                    ? "Deselect all"
                    : "Select all"}
                </button>
              </div>

              {/* Schedule list */}
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {modal.schedules.map((schedule) => {
                  const isSelected = modal.selectedIds.includes(schedule.id);
                  const days = (Array.isArray(schedule.daysOfWeek) ? schedule.daysOfWeek : [])
                    .sort((a, b) => a - b)
                    .map((d) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d])
                    .join(", ");
                  const start = schedule.startDate
                    ? new Date(schedule.startDate).toLocaleDateString()
                    : "—";
                  const end = schedule.endDate
                    ? new Date(schedule.endDate).toLocaleDateString()
                    : "Ongoing";
                  return (
                    <button
                      key={schedule.id}
                      type="button"
                      onClick={() =>
                        setModal((m) => ({
                          ...m,
                          selectedIds: isSelected
                            ? m.selectedIds.filter((id) => id !== schedule.id)
                            : [...m.selectedIds, schedule.id],
                        }))
                      }
                      className={`w-full text-left flex items-start gap-3 p-3 rounded-lg border transition-colors ${
                        isSelected
                          ? "border-orange-300 bg-orange-50 dark:border-orange-700 dark:bg-orange-900/20"
                          : "border-border hover:bg-muted/50"
                      }`}
                    >
                      <div className="mt-0.5 text-orange-500 flex-shrink-0">
                        {isSelected ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4 text-muted-foreground" />}
                      </div>
                      <div className="space-y-0.5 min-w-0">
                        <p className="font-medium text-sm truncate">{schedule.shift?.shiftName || "—"}</p>
                        <p className="text-xs text-muted-foreground">{days}</p>
                        <p className="text-xs text-muted-foreground">{start} → {end}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <DialogFooter className="gap-2">
              <Button
                variant="outline"
                disabled={modal.applying}
                onClick={() => {
                  setModal((m) => ({ ...m, open: false }));
                  onSkip();
                }}
              >
                Skip
              </Button>
              <Button
                onClick={onApply}
                disabled={modal.applying || modal.selectedIds.length === 0}
                className="bg-orange-500 hover:bg-orange-600 text-white"
              >
                {modal.applying ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin mr-2" />
                    Applying…
                  </>
                ) : (
                  <>
                    <CalendarDays className="h-4 w-4 mr-2" />
                    Apply {modal.selectedIds.length > 0 ? `(${modal.selectedIds.length})` : ""}
                  </>
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
    </>
  );
}
