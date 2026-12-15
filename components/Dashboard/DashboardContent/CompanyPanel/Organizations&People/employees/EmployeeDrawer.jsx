"use client";

// Employee details: a drawer with what's set, and one box with what's missing.

import { Car, UserCheck, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { EmployeeAvatar, RolePill } from "./EmployeesList";
import { fmtDate, fmtStamp, isActive, ROLE_LABELS } from "./employeesShared";

export default function EmployeeDrawer({ row, canManage, isSelf, onClose, onEdit, onToggleActive }) {
  const active = row ? isActive(row) : false;
  const sections = row ? [
    ["Account", [
      ["Username", row.username],
      ["Email", row.email],
      ["Phone", row.profile?.phoneNumber],
      ["Address", row.address],
    ]],
    ["Employment", [
      ["Employee ID", row.employeeId],
      ["Department", row.departmentName],
      ["Job title", row.title],
      ["Hire date", fmtDate(row.hireDate)],
      ["Supervisor", row.supervisorName && `${row.supervisorName}${row.supervisorKind === "department" ? " (department supervisor)" : ""}`],
      ["Employment status", row.employmentStatusText],
      ["Employment type", row.employmentTypeText],
      ["Exempt status", row.exemptStatusText],
      ["Work location", row.workLocationText],
      ["Time zone", row.timeZoneText],
    ]],
  ] : [];
  const fields = sections.flatMap(([, list]) => list);
  const missing = fields.filter(([, v]) => !v).map(([k]) => k);
  const pct = fields.length ? Math.round(((fields.length - missing.length) / fields.length) * 100) : 100;
  // Shown when set, never counted as missing
  const shown = row ? [
    sections[0],
    [sections[1][0], [...sections[1][1], ["Probation ends", row.probationText]]],
    ["Record", [["Internal ID", row.id], ["Created", fmtStamp(row.createdAt)], ["Last updated", fmtStamp(row.updatedAt)]]],
  ] : [];

  return (
    <Sheet open={Boolean(row)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        {row && (
          <>
            <div className="flex items-start gap-3 border-b p-5 pr-12">
              <EmployeeAvatar row={row} className="h-12 w-12 text-base" />
              <div className="min-w-0 space-y-1">
                <SheetTitle className="flex items-center gap-1.5 break-words leading-tight">
                  {row.name}
                  {row.isDriver && <Car className="h-4 w-4 shrink-0 text-muted-foreground" aria-label="Driver schedule" />}
                </SheetTitle>
                <SheetDescription className="break-all">{row.email}</SheetDescription>
                <div className="flex flex-wrap gap-1.5">
                  <RolePill role={row.role} label={ROLE_LABELS[row.role]} />
                  <span className={cn(
                    "rounded-full px-2 py-0.5 text-xs font-medium",
                    active ? "bg-green-100 text-green-800 dark:bg-green-950/40 dark:text-green-300" : "bg-muted text-muted-foreground"
                  )}>
                    {active ? "Active" : "Inactive"}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex-1 space-y-6 overflow-y-auto p-5">
              {missing.length > 0 && (
                <div className="space-y-2 rounded-lg border p-3 text-sm">
                  <div className="flex justify-between gap-2">
                    <strong>Profile {pct}% complete</strong>
                    <span className="text-muted-foreground">{missing.length === 1 ? "1 field not set" : `${missing.length} fields not set`}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    {/* width computed from the fields that are set */}
                    <div className="h-full rounded-full bg-orange-500" style={{ width: `${pct}%` }} />
                  </div>
                  <p className="text-muted-foreground">Missing: {missing.join(", ")}</p>
                  {canManage && !isSelf && (
                    <Button size="sm" variant="outline" onClick={() => onEdit(row, { openMore: true })}>Complete profile</Button>
                  )}
                </div>
              )}
              {shown.map(([title, list]) => {
                const set = list.filter(([, v]) => v);
                return set.length > 0 && (
                  <section key={title}>
                    <h3 className="mb-2 text-sm font-semibold">{title}</h3>
                    <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-2 text-sm">
                      {set.map(([k, v]) => (
                        <div key={k} className="contents">
                          <dt className="text-muted-foreground">{k}</dt>
                          <dd className={cn("min-w-0 break-words", k === "Internal ID" && "break-all font-mono text-xs leading-5")}>{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                );
              })}
            </div>

            {canManage && (
              <div className="space-y-2 border-t p-4">
                <div className="flex gap-2">
                  <Button className="flex-1 bg-orange-500 text-white hover:bg-orange-600" onClick={() => onEdit(row)} disabled={isSelf}>Edit employee</Button>
                  <Button variant="outline" className={cn("gap-1.5", active && "text-destructive hover:text-destructive")} onClick={() => onToggleActive(row)} disabled={isSelf}>
                    {active ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
                    {active ? "Deactivate" : "Reactivate"}
                  </Button>
                </div>
                {isSelf && <p className="text-xs text-muted-foreground">You can&apos;t change your own account here.</p>}
              </div>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
